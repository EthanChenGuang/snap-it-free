-- Rounds the pickup point of people's own posts to three decimals (about 100 m). NOT RUN: needs the owner's approval,
-- and only after branch exec/privacy-fixes is live (in main since PR 30), because the older app still stores exact points.
-- Changes lat, lng, geom and content_hash of rows with source 'ugc'. Listings of other sites are never touched.
-- content_hash was made from the title, the photo and the exact point, so the point could be worked out from it. For
-- people's own posts nothing reads it; the new value is made from the id.
-- It cannot be undone: the exact points are gone from the table afterwards. That is the purpose. Backups made earlier
-- keep them as long as they exist.
-- Run the three steps one after the other. Running all of it again changes nothing.

-- STEP 1. Count. Read only. Put `to_change` into step 2.
select count(*) as own_posts,
  count(*) filter (where lat is distinct from round(lat::numeric, 3)::double precision
                      or lng is distinct from round(lng::numeric, 3)::double precision) as to_change
from public.listings
where source = 'ugc' and lat is not null and lng is not null;

-- STEP 2. Change. One transaction: any difference from what is expected undoes everything.
do $$
declare
  expected constant integer := -1; -- <<< the number from step 1
  changed integer;
  wrong integer;
begin
  set local lock_timeout = '3s';
  if expected < 0 then
    raise exception 'Put the number from step 1 into "expected" first';
  end if;

  create temp table own_posts_before on commit drop as
    select l.id, l.city, l.lat, l.lng, to_jsonb(l) - 'lat' - 'lng' - 'geom' - 'content_hash' as rest,
      (select count(*) from public.listing_events e where e.listing_id = l.id) as events
    from public.listings l where l.source = 'ugc' and l.lat is not null and l.lng is not null
    for update of l;

  create temp table city_box on commit drop as
  -- lib/geo/italian-cities.ts: a post outside the box of its city is shown under "other".
  select * from (values
    ('venezia', 45.0, 45.7, 12.1, 12.6),
    ('padova', 45.3, 45.5, 11.7, 12.0),
    ('milano', 45.35, 45.55, 9.0, 9.3),
    ('firenze', 43.7, 43.85, 11.15, 11.35),
    ('roma', 41.75, 42.05, 12.35, 12.65),
    ('napoli', 40.75, 40.95, 14.1, 14.45),
    ('perugia', 43.0, 43.22, 12.3, 12.5),
    ('torino', 44.95, 45.15, 7.55, 7.85),
    ('prato', 43.82, 43.95, 11.02, 11.18),
    ('bologna', 44.37, 44.61, 11.19, 11.49),
    ('brescia', 45.42, 45.66, 10.07, 10.37),
    ('genova', 44.29, 44.53, 8.78, 9.08),
    ('verona', 45.32, 45.56, 10.84, 11.14)
  ) as box (city, lat_min, lat_max, lng_min, lng_max);

  with box as (select * from city_box), rounded as (
    select l.id,
      case when l.lat < b.lat_min and round(l.lat::numeric, 3) >= b.lat_min then floor(l.lat::numeric * 1000) / 1000
           when l.lat > b.lat_max and round(l.lat::numeric, 3) <= b.lat_max then ceil(l.lat::numeric * 1000) / 1000
           else round(l.lat::numeric, 3) end::double precision as lat,
      case when l.lng < b.lng_min and round(l.lng::numeric, 3) >= b.lng_min then floor(l.lng::numeric * 1000) / 1000
           when l.lng > b.lng_max and round(l.lng::numeric, 3) <= b.lng_max then ceil(l.lng::numeric * 1000) / 1000
           else round(l.lng::numeric, 3) end::double precision as lng
    from public.listings l left join box b on b.city = l.city
    where l.source = 'ugc' and l.lat is not null and l.lng is not null
  )
  update public.listings l
  set lat = r.lat, lng = r.lng,
    geom = extensions.st_setsrid(extensions.st_makepoint(r.lng, r.lat), 4326)::extensions.geography,
    content_hash = encode(sha256(convert_to(l.id::text, 'UTF8')), 'hex')
  from rounded r
  where l.id = r.id and l.source = 'ugc' and (l.lat, l.lng) is distinct from (r.lat, r.lng);
  get diagnostics changed = row_count;
  if changed <> expected then
    raise exception 'Expected % rows, found %. Nothing was changed', expected, changed;
  end if;

  select count(*) into wrong
  from own_posts_before o
  left join public.listings l on l.id = o.id
  left join city_box b on b.city = o.city
  where l.id is null
    or to_jsonb(l) - 'lat' - 'lng' - 'geom' - 'content_hash' <> o.rest
    or abs(l.lat - o.lat) >= 0.001 or abs(l.lng - o.lng) >= 0.001
    or (select count(*) from public.listing_events e where e.listing_id = o.id) <> o.events
    or (o.lat between b.lat_min and b.lat_max and o.lng between b.lng_min and b.lng_max)
       is distinct from (l.lat between b.lat_min and b.lat_max and l.lng between b.lng_min and b.lng_max);
  if wrong <> 0 then
    raise exception '% rows would change in another way. Nothing was changed', wrong;
  end if;
  raise notice 'Rounded % posts', changed;
end $$;

-- STEP 3. Check. Read only. Both numbers must be 0.
select
  count(*) filter (where lat is distinct from round(lat::numeric, 3)::double precision
                      or lng is distinct from round(lng::numeric, 3)::double precision) as still_exact,
  count(*) filter (where abs(extensions.st_y(geom::extensions.geometry) - lat) > 1e-9
                      or abs(extensions.st_x(geom::extensions.geometry) - lng) > 1e-9) as geom_differs
from public.listings
where source = 'ugc' and lat is not null and lng is not null;
