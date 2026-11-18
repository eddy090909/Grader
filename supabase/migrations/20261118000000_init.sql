-- TA Grading Assistant: initial schema
-- Every table has Row Level Security enabled. Server-side writes that must bypass
-- RLS (usage counters, cron cleanup, admin actions) use the service role key.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  role text not null default 'ta' check (role in ('ta', 'admin')),
  -- null = use DEFAULT_MONTHLY_CAP from the environment
  monthly_cap integer check (monthly_cap is null or monthly_cap >= 0),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create policy "profiles: read own" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
-- No insert/update/delete policies: profiles are created by trigger and edited
-- only through server routes using the service role.

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- assignments (shared library)
-- ---------------------------------------------------------------------------
create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  instructions text not null default '',
  entry_filename text,
  rubric_items jsonb not null default '[]'::jsonb,
  tests jsonb not null default '[]'::jsonb,
  rules jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index assignments_title_idx on public.assignments using gin (to_tsvector('english', title));

alter table public.assignments enable row level security;

create policy "assignments: anyone signed in can read" on public.assignments
  for select using (auth.uid() is not null);
create policy "assignments: anyone signed in can create" on public.assignments
  for insert with check (auth.uid() is not null and created_by = auth.uid());
create policy "assignments: creator or admin can update" on public.assignments
  for update using (created_by = auth.uid() or public.is_admin());
create policy "assignments: creator or admin can delete" on public.assignments
  for delete using (created_by = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------------
-- grading sessions
-- ---------------------------------------------------------------------------
create table public.grading_sessions (
  id uuid primary key default gen_random_uuid(),
  ta_id uuid not null references public.profiles (id) on delete cascade,
  assignment_id uuid references public.assignments (id) on delete set null,
  -- assignment title snapshot so history still reads well if the assignment is deleted
  assignment_title text,
  status text not null default 'uploading'
    check (status in ('uploading', 'grading', 'reviewing', 'exported', 'purged')),
  -- entry file chosen by the TA when it can't be detected ("ask once per session")
  entry_choice text,
  -- canonical mistake groups produced after grading: [{id, label, tags[]}]
  mistake_groups jsonb,
  -- calibration examples (phase 2)
  calibration jsonb,
  -- AI cost of session-level calls (mistake grouping)
  session_cost_usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  purged_at timestamptz
);

create index grading_sessions_ta_idx on public.grading_sessions (ta_id, created_at desc);
create index grading_sessions_expires_idx on public.grading_sessions (expires_at) where purged_at is null;

alter table public.grading_sessions enable row level security;

create policy "sessions: owner only" on public.grading_sessions
  for all using (ta_id = auth.uid()) with check (ta_id = auth.uid());

-- ---------------------------------------------------------------------------
-- submissions (student data; purged on export or after 30 days)
-- ---------------------------------------------------------------------------
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.grading_sessions (id) on delete cascade,
  anon_label text not null,
  student_name text not null,
  canvas_user_id text,
  canvas_submission_id text,
  is_late boolean not null default false,
  files jsonb not null default '{}'::jsonb,
  -- notes from parsing, e.g. "filename didn't match Canvas pattern"
  parse_flags jsonb not null default '[]'::jsonb,
  entry_file text,
  created_at timestamptz not null default now()
);

create index submissions_session_idx on public.submissions (session_id);

alter table public.submissions enable row level security;

create policy "submissions: session owner only" on public.submissions
  for all using (exists (select 1 from public.grading_sessions s where s.id = session_id and s.ta_id = auth.uid()))
  with check (exists (select 1 from public.grading_sessions s where s.id = session_id and s.ta_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- run results
-- ---------------------------------------------------------------------------
create table public.run_results (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  test_id text not null,
  stdout text not null default '',
  stderr text not null default '',
  exception jsonb, -- {type, message, line, file}
  timed_out boolean not null default false,
  passed boolean not null default false,
  duration_ms integer not null default 0,
  note text,
  created_at timestamptz not null default now(),
  unique (submission_id, test_id)
);

alter table public.run_results enable row level security;

create policy "run_results: session owner only" on public.run_results
  for all using (exists (
    select 1 from public.submissions sub join public.grading_sessions s on s.id = sub.session_id
    where sub.id = submission_id and s.ta_id = auth.uid()))
  with check (exists (
    select 1 from public.submissions sub join public.grading_sessions s on s.id = sub.session_id
    where sub.id = submission_id and s.ta_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- grades
-- ---------------------------------------------------------------------------
create table public.grades (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.submissions (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'done', 'error')),
  error text,
  ai_score numeric(8, 2),
  max_score numeric(8, 2),
  items jsonb not null default '[]'::jsonb,
  deductions jsonb not null default '[]'::jsonb,
  issue_tags text[] not null default '{}',
  confidence numeric(4, 3),
  queue_color text check (queue_color in ('green', 'yellow', 'red')),
  flags jsonb not null default '[]'::jsonb,
  final_score numeric(8, 2),
  approved boolean not null default false,
  approved_at timestamptz,
  ta_comment text,
  student_comment text,
  model_used text,
  grading_mode text check (grading_mode in ('ai', 'style_only', 'tests_only', 'escalated', 'deterministic')),
  -- earlier results kept when a grade is escalated or retried: [{model, mode, result, at}]
  history jsonb not null default '[]'::jsonb,
  validation_failures integer not null default 0,
  -- 'escalate' when the next request for this submission should use the stronger model
  pending_step text check (pending_step in ('escalate')),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  counted_in_usage boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.grades enable row level security;

create policy "grades: session owner only" on public.grades
  for all using (exists (
    select 1 from public.submissions sub join public.grading_sessions s on s.id = sub.session_id
    where sub.id = submission_id and s.ta_id = auth.uid()))
  with check (exists (
    select 1 from public.submissions sub join public.grading_sessions s on s.id = sub.session_id
    where sub.id = submission_id and s.ta_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- usage (per TA per month)
-- ---------------------------------------------------------------------------
create table public.usage (
  ta_id uuid not null references public.profiles (id) on delete cascade,
  month text not null, -- 'YYYY-MM'
  submissions_graded integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  escalations integer not null default 0,
  ai_calls integer not null default 0,
  estimated_cost_usd numeric(12, 6) not null default 0,
  primary key (ta_id, month)
);

alter table public.usage enable row level security;

create policy "usage: read own or admin" on public.usage
  for select using (ta_id = auth.uid() or public.is_admin());

create or replace function public.increment_usage(
  p_ta uuid, p_month text, p_graded integer, p_input bigint, p_output bigint,
  p_escalations integer, p_calls integer, p_cost numeric
) returns void
language sql security definer set search_path = public as $$
  insert into public.usage as u (ta_id, month, submissions_graded, input_tokens, output_tokens, escalations, ai_calls, estimated_cost_usd)
  values (p_ta, p_month, p_graded, p_input, p_output, p_escalations, p_calls, p_cost)
  on conflict (ta_id, month) do update set
    submissions_graded = u.submissions_graded + excluded.submissions_graded,
    input_tokens = u.input_tokens + excluded.input_tokens,
    output_tokens = u.output_tokens + excluded.output_tokens,
    escalations = u.escalations + excluded.escalations,
    ai_calls = u.ai_calls + excluded.ai_calls,
    estimated_cost_usd = u.estimated_cost_usd + excluded.estimated_cost_usd;
$$;

revoke execute on function public.increment_usage from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- anonymous aggregate stats kept after student data is deleted
-- ---------------------------------------------------------------------------
create table public.session_stats (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid references public.assignments (id) on delete cascade,
  submissions integer not null,
  mean_score numeric(8, 2),
  max_score numeric(8, 2),
  -- [{label, count}] — mistake groups only, no student identifiers
  issue_groups jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.session_stats enable row level security;

create policy "session_stats: anyone signed in can read" on public.session_stats
  for select using (auth.uid() is not null);
