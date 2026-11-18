-- Phase 3: Canvas integration.
-- A TA's personal access token, encrypted by the app (AES-256-GCM, key in CANVAS_TOKEN_ENCRYPTION_KEY).
-- Only the server (service role) reads or writes this table.
create table public.canvas_credentials (
  ta_id uuid primary key references public.profiles (id) on delete cascade,
  base_url text not null,
  token_encrypted text not null, -- base64(iv | tag | ciphertext)
  token_last4 text not null,
  canvas_user_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.canvas_credentials enable row level security;
-- No policies: authenticated users can't read or write it directly.
revoke all on public.canvas_credentials from authenticated, anon;

alter table public.grading_sessions
  add column canvas_course_id text,
  add column canvas_assignment_id text,
  add column canvas_assignment_name text;

grant update (canvas_course_id, canvas_assignment_id, canvas_assignment_name) on public.grading_sessions to authenticated;

-- When grades were posted to Canvas (Phase 3, explicit confirmation only).
alter table public.grades add column canvas_posted_at timestamptz;
