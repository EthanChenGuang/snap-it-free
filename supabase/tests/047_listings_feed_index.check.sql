-- Run against a throwaway database after every migration, 047 included. Raises on the first failed
-- expectation; prints CHECKS PASSED otherwise. Rolls back its data.
begin;

insert into public.listings (source, external_id, title, photo_url, external_url, lat, lng, city, posted_at,
  expires_at, status, content_hash)
select 'subito', 'feed-idx-' || g, 'Item ' || g, 'https://example.test/p.jpg', 'https://example.test/' || g,
  45.4, 11.9, 'padova', now() - g * interval '3 minutes', now() + interval '90 days',
  (case when g % 10 = 0 then 'expired' else 'active' end)::public.listing_status, 'h' || g
from generate_series(1, 20000) g;
analyze public.listings;

-- The base table with the listings_public conditions: 048's security barrier keeps the ordering of the view
-- itself out of reach of any index.
do $$
declare
  feed_where constant text := $w$
    ((status = 'active' and expires_at > now()) or (status = 'claimed' and source = 'ugc' and expires_at > now()))
    and (zone is not null or (city is not null and lat is not null and lng is not null)
      or (source = 'ugc' and lat is not null and lng is not null))
    and posted_at >= now() - interval '180 days'$w$;
  plan json;
begin
  execute 'explain (format json) select id, title from public.listings where ' || feed_where
    || ' order by posted_at desc limit 24' into plan;
  assert plan::text like '%listings_feed_idx%', 'newest page uses the feed index';
  assert plan::text not like '%"Sort"%', 'newest page needs no sort';
end $$;

do $$ begin raise notice 'CHECKS PASSED (047)'; end $$;
rollback;
