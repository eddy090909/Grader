-- Column-level privileges: TAs can only change review fields on grades and run results
-- they own. Usage accounting columns are written by the server with the service role.

revoke insert, update on public.grades from authenticated, anon;
grant update (deductions, final_score, approved, approved_at, ta_comment, student_comment, flags)
  on public.grades to authenticated;

revoke update on public.profiles from authenticated, anon;
revoke insert, update, delete on public.usage from authenticated, anon;
revoke insert, update, delete on public.session_stats from authenticated, anon;

-- Submissions: TAs create them (upload) and may fix name/late/entry in the preview, but files are immutable after upload.
revoke update on public.submissions from authenticated, anon;
grant update (student_name, is_late, entry_file, canvas_user_id) on public.submissions to authenticated;

-- Sessions: status / entry choice / calibration are TA-editable; cost and mistake groups are server-written.
revoke update on public.grading_sessions from authenticated, anon;
grant update (status, entry_choice, calibration) on public.grading_sessions to authenticated;
