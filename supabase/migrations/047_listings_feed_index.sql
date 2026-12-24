-- Home feed: "newest 24 live listings" and the exact live count each read every live row, because no index
-- matches the order or covers the listings_public conditions. Under load they hit the anon role's 3 s
-- statement_timeout. This index serves both: the first in order (stops after 24 rows), the second as an
-- index-only scan. The INCLUDE list is every column the view's WHERE reads, plus owner_user_id, which 048 adds.
-- Additive only; the app works with or without it. Building it blocks writes (not reads) to listings briefly.

create index if not exists listings_feed_idx
  on public.listings (posted_at desc, id desc)
  include (status, source, expires_at, zone, city, lat, lng, owner_user_id)
  where status in ('active', 'claimed');
