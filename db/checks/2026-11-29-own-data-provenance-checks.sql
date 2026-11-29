-- Checks for db/migrations/2026-11-29-own-data-provenance.sql, run inside one transaction that ALWAYS aborts: the block
-- ends with RAISE EXCEPTION, so the test rows it writes are rolled back whatever happens.
-- The message carries the result: "OWN-DATA PASSED" or "OWN-DATA FAILED", then one item per check.
do $$
declare
  out text := '';
  bad int := 0;
  n int;
  pid uuid;
  priv text;
begin
  select id into pid from public.places where status = 'approved' order by id limit 1;

  -- As the owner (the agents' service role bypasses RLS the same way): the CHECKs and the cascade key work.
  select count(*) into n from public.places where location_source is not null;
  if n = 0 then out := out || 'location_source empty; '; else out := out || 'location_source HAS VALUES; '; bad := bad + 1; end if;

  insert into public.place_field_sources (place_id, field_group, source_type, url, captured_at, note)
  values (pid, 'ubicacion', 'osm', 'https://www.openstreetmap.org/node/1', now(), 'ensayo 2026-11-29');
  out := out || 'field source insert ok; ';
  begin
    insert into public.place_field_sources (place_id, field_group, source_type, captured_at)
    values (pid, 'ubicacion', 'google', now());
    out := out || 'source_type google ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'source_type google rejected; ';
  end;
  begin
    insert into public.place_field_sources (place_id, field_group, source_type, captured_at)
    values (pid, 'rating', 'admin', now());
    out := out || 'field_group rating ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'field_group rating rejected; ';
  end;
  begin
    update public.places set location_source = 'google' where id = pid;
    out := out || 'places.location_source google ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'places.location_source google rejected; ';
  end;
  begin
    insert into public.discovery_leads (found_by) values ('search');
    out := out || 'empty lead ACCEPTED; '; bad := bad + 1;
  exception when check_violation then out := out || 'empty lead rejected; ';
  end;
  insert into public.discovery_leads (external_id, found_by, query) values ('ensayo-own-data-2026-11-29', 'search', 'ensayo');
  out := out || 'lead insert ok; ';

  -- As anon: nothing on the new tables, no read of the new column, the public read of places unchanged.
  execute 'set local role anon';
  foreach priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'] loop
    if has_table_privilege('anon', 'public.place_field_sources', priv)
       or has_table_privilege('anon', 'public.discovery_leads', priv) then
      out := out || 'anon HAS ' || priv || '; '; bad := bad + 1;
    end if;
  end loop;
  out := out || 'anon privileges checked; ';
  begin
    perform location_source from public.places limit 1;
    out := out || 'places.location_source READABLE; '; bad := bad + 1;
  exception when insufficient_privilege then out := out || 'places.location_source denied; ';
  end;
  begin
    perform 1 from public.place_field_sources limit 1;
    out := out || 'place_field_sources READABLE; '; bad := bad + 1;
  exception when insufficient_privilege then out := out || 'place_field_sources denied; ';
  end;
  select count(*) into n from (
    select id, name, lat, lng, category, country, city, region, address, safety_level, status, source, phone,
           website, opening_hours, social_url, rating, user_ratings_total, vote_count, community_warning_at
    from public.places where status = 'approved' limit 5) s;
  if n > 0 then out := out || 'places public read ok; '; else out := out || 'places public read EMPTY; '; bad := bad + 1; end if;

  if bad = 0 then
    raise exception 'OWN-DATA PASSED: %', out;
  else
    raise exception 'OWN-DATA FAILED (% problems): %', bad, out;
  end if;
end $$;
