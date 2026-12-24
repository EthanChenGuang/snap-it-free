-- What the API roles may do on listings: signed-in users read, and set status and reserved_at on their own posts
-- (lib/ugc/patch-listing-status.ts). listings_public is read-only. Posts are created over the direct database
-- connection, reports are counted by a security definer trigger, and the scraper, admin tools and account deletion
-- use the service role. Safe to run again. A migration that drops and recreates listings_public must repeat its
-- two statements below.
--
-- Rollback:
--   grant insert, update on public.listings to authenticated;
--   alter policy "ugc_update_own" on public.listings with check (owner_user_id = auth.uid());

begin;

set local lock_timeout = '3s';

-- Start from nothing, then grant what the app uses.
revoke all on public.listings from public, anon, authenticated;
grant select, update (status, reserved_at) on public.listings to authenticated;

revoke all on public.listings_public from public, anon, authenticated;
grant select on public.listings_public to anon, authenticated;

drop policy if exists "ugc_update_own" on public.listings;
create policy "ugc_update_own"
  on public.listings for update to authenticated
  using (owner_user_id = auth.uid() and source = 'ugc')
  with check (owner_user_id = auth.uid() and source = 'ugc');

commit;
