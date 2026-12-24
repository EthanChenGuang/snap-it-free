-- Run against a throwaway database after every migration, 050 included. Raises on the first failed
-- expectation; prints CHECKS PASSED otherwise. Rolls back its data.
begin;

do $$
declare
  bucket storage.buckets%rowtype;
begin
  select * into strict bucket from storage.buckets where id = 'ugc-photos';
  assert bucket.public, 'photos stay publicly readable';
  assert bucket.allowed_mime_types = array['image/jpeg'], 'only the type the upload route stores';
  assert bucket.file_size_limit = 10485760, 'limit is 10 MiB';
end $$;

-- Running the migration again restores the limits and leaves other buckets alone.
insert into storage.buckets (id, name, public) values ('other-bucket', 'other-bucket', false);
update storage.buckets set allowed_mime_types = null, file_size_limit = null where id = 'ugc-photos';
\ir ../migrations/050_ugc_photos_bucket_limits.sql

do $$
begin
  assert (select count(*) = 1 from storage.buckets
    where id = 'ugc-photos' and public and allowed_mime_types = array['image/jpeg']
      and file_size_limit = 10485760), 'a second run gives the same result';
  assert (select allowed_mime_types is null and file_size_limit is null and not public
    from storage.buckets where id = 'other-bucket'), 'other buckets are unchanged';
end $$;

do $$ begin raise notice 'CHECKS PASSED (050)'; end $$;
rollback;
