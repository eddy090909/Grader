-- Exact monthly cap under parallel grading.
--
-- Before: each request read the counter, compared it with the cap, called the AI and only then
-- incremented, so N submissions graded at once could all pass the check and overshoot by N-1.
-- Now a request reserves its slot before the AI call with one conditional UPDATE (row-locked),
-- and the grade's counted_in_usage flag makes the reservation idempotent per submission.

create or replace function public.reserve_usage_slot(
  p_ta uuid, p_month text, p_submission uuid, p_cap integer
) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  -- Already counted (a retry or escalation of the same submission): no new slot needed.
  if exists (select 1 from public.grades where submission_id = p_submission and counted_in_usage) then
    return true;
  end if;

  insert into public.usage (ta_id, month) values (p_ta, p_month) on conflict (ta_id, month) do nothing;

  update public.usage set submissions_graded = submissions_graded + 1
    where ta_id = p_ta and month = p_month and submissions_graded < p_cap;
  if not found then
    return false; -- cap reached
  end if;

  insert into public.grades (submission_id, counted_in_usage) values (p_submission, true)
    on conflict (submission_id) do update set counted_in_usage = true
    where public.grades.counted_in_usage = false;
  if not found then
    -- A concurrent request for the same submission reserved first: give our slot back.
    update public.usage set submissions_graded = submissions_graded - 1 where ta_id = p_ta and month = p_month;
  end if;
  return true;
end;
$$;

-- Give a slot back when the AI call failed outright, so an outage doesn't use up the month.
create or replace function public.release_usage_slot(
  p_ta uuid, p_month text, p_submission uuid
) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.grades set counted_in_usage = false
    where submission_id = p_submission and counted_in_usage;
  if found then
    update public.usage set submissions_graded = greatest(submissions_graded - 1, 0)
      where ta_id = p_ta and month = p_month;
  end if;
end;
$$;

revoke execute on function public.reserve_usage_slot from public, anon, authenticated;
revoke execute on function public.release_usage_slot from public, anon, authenticated;
