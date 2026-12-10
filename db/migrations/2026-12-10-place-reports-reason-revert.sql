-- Undo of 2026-12-10-place-reports-reason.sql (ADR-014). Refuses while any report has a reason or no note: those rows
-- are real reports, and reverting would have to drop or invent data. One transaction.
begin;

do $$
begin
  if exists (select 1 from public.place_reports where reason is not null or description is null) then
    raise exception 'place_reports has rows with a reason or without a note: review them before reverting';
  end if;
end $$;

drop policy if exists "public can submit place reports" on public.place_reports;
create policy "public can submit place reports"
  on public.place_reports
  for insert
  to anon, authenticated
  with check (
    status = 'new'
    and published_at is null
    and (place_id is not null or place_name_text is not null)
    and char_length(description) between 5 and 2000
  );

alter table public.place_reports drop constraint if exists place_reports_has_content;
alter table public.place_reports alter column description set not null;
alter table public.place_reports drop constraint if exists place_reports_reason_check;
alter table public.place_reports drop column if exists reason;

commit;
