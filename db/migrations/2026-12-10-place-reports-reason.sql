-- ADR-014 (docs/plans/PLAN-app-102-compartir-reportar-recomendar.md, step 1): the reason of a report sent from a place's
-- card («Reportar un problema», web and app). Additive: one nullable column; description may be NULL only when there is
-- a reason (the note is optional there). The «Contanos» form and the chat send no reason and keep working as they do.
-- Nothing becomes readable: place_reports keeps no SELECT for anon, and only the INSERT policy is replaced.
-- Same statements as the PLACE-REPORTS-REASON block of db/schema.sql (plus the policy); idempotent, one transaction.
-- Staging first: python -m scripts.staging_db --project-ref egqclfomloqmddvlpepx --file <this file> --apply
-- Production: only with the «dale». Undo: db/migrations/2026-12-10-place-reports-reason-revert.sql
begin;

alter table public.place_reports add column if not exists reason text;
alter table public.place_reports drop constraint if exists place_reports_reason_check;
alter table public.place_reports add constraint place_reports_reason_check
  check (reason is null or (report_type = 'negative' and place_id is not null and reason in
         ('not_100', 'no_gf_options', 'closed_moved', 'wrong_info', 'other')));
-- The column check (5 to 2000 characters) stays: a NULL passes it, a short note does not.
alter table public.place_reports alter column description drop not null;
alter table public.place_reports drop constraint if exists place_reports_has_content;
alter table public.place_reports add constraint place_reports_has_content
  check (description is not null or reason is not null);

drop policy if exists "public can submit place reports" on public.place_reports;
create policy "public can submit place reports"
  on public.place_reports
  for insert
  to anon, authenticated
  with check (
    status = 'new'
    and published_at is null
    and (place_id is not null or place_name_text is not null)
    and (description is not null or reason is not null)
    and (description is null or char_length(description) between 5 and 2000)
  );

commit;
