-- Phase 2: comment tone per session. Calibration now stores {requested, examples[]}.
alter table public.grading_sessions
  add column comment_tone text not null default 'encouraging' check (comment_tone in ('encouraging', 'brief'));

grant update (comment_tone) on public.grading_sessions to authenticated;
