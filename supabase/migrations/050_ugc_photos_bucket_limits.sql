-- Limits for the bucket with the photos of user posts, so that storage accepts what the app stores.
-- Type: app/api/ugc/upload converts every accepted photo (JPEG, PNG, WebP) to JPEG before storing it.
-- Size: the route accepts up to 5 MiB, but the converted JPEG can be larger than the original, so the limit is
-- 10 MiB. A very large, very strongly compressed WebP could still exceed it and is then refused.
-- Files already stored are not touched. Safe to run again.
--
-- Rollback:
--   update storage.buckets set allowed_mime_types = null, file_size_limit = null where id = 'ugc-photos';

insert into storage.buckets (id, name, public, allowed_mime_types, file_size_limit)
values ('ugc-photos', 'ugc-photos', true, array['image/jpeg'], 10485760)
on conflict (id) do update
  set allowed_mime_types = excluded.allowed_mime_types,
      file_size_limit = excluded.file_size_limit;
