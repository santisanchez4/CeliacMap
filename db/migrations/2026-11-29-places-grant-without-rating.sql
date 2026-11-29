-- ADR-012, T9: rating and user_ratings_total (Google Places content) leave the public read of places.
-- The site (js/map.js, js/ranking.js) and the chat function stopped reading them in the same PR. APPLY ONLY AFTER both
-- are live: (1) the Pages deploy of that commit, (2) `chat` redeployed from it (verify_jwt=false, source = HEAD).
-- An older reader that still selects them gets a 401 / 42501 once this runs (including the demo APK 0.1.0).
-- The columns and their values stay; T12 drops them. Same grant as the PLACES-PUBLIC-COLUMNS block of db/schema.sql.
-- Staging first: python -m scripts.staging_db --project-ref egqclfomloqmddvlpepx --file <this file> --apply
-- Production, only with the «dale»: node_modules/.bin/supabase db query --linked --file <this file>
begin;

-- PLACES-PUBLIC-COLUMNS-BEGIN
-- places: the public read is a COLUMN allowlist (privacy phase 1, 2026-09-29). The anon key is
-- public, and places also holds business contact data and internal review columns
-- (contact_email, contact_email_checked_at, outreach_*, validation_notes, validation_confidence,
-- flags, recommendation, external_id, verified, geocode_method, created_at, updated_at): none of
-- them is granted. The list is exactly what the public readers select, filter or order by:
-- js/map.js, js/ranking.js, js/report.js and the chat Edge Function (anon key). id and status are
-- also read by the place_votes WITH CHECK subquery, which runs as anon. community_opinions runs
-- with its owner's rights and is not affected. tests/test_places_public_columns.py keeps this list
-- and the readers in step. A new public column needs a grant here (and a migration).
revoke all on public.places from anon, authenticated;
grant select (
  id, name, lat, lng, category, country, city, region, address, safety_level, status, source,
  phone, website, opening_hours, social_url, vote_count,
  community_warning_at
) on public.places to anon, authenticated;
-- rating / user_ratings_total left the grant on 2026-11-29 (ADR-012: Google Places content is not published;
-- db/migrations/2026-11-29-places-grant-without-rating.sql). The columns stay until T12 drops them.
-- PLACES-PUBLIC-COLUMNS-END

commit;

notify pgrst, 'reload schema';
