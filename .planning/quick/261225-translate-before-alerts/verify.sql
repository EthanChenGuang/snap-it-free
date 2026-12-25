-- Throwaway database only: the tables the run touches, with the columns, keys and checks of supabase/migrations.
create role anon nologin; create role service_role nologin bypassrls;
create table listings (id uuid primary key default gen_random_uuid(), source text not null, title text not null, description text,
  category text, title_en text, title_zh text, description_en text, description_zh text, category_en text, category_zh text,
  zone text, city text, lat float8, lng float8, status text not null default 'active', posted_at timestamptz not null, expires_at timestamptz not null);
create table listing_events (id uuid primary key default gen_random_uuid(), listing_id uuid not null references listings on delete cascade,
  status text not null default 'pending', created_at timestamptz not null default now(), processed_at timestamptz);
create table alerts (id uuid primary key default gen_random_uuid(), user_id uuid not null, keyword text, zone text, city text, enabled boolean default true, created_at timestamptz default now());
create table alert_matches (user_id uuid, alert_id uuid references alerts, listing_id uuid references listings, read_at timestamptz,
  created_at timestamptz default now(), primary key (user_id, alert_id, listing_id));
create table profiles (user_id uuid primary key, language text);
create table user_notification_prefs (user_id uuid primary key, dnd_enabled boolean, quiet_start text, quiet_end text);
create table push_subscriptions (id uuid primary key, user_id uuid, endpoint text, p256dh text, auth text);
create table scraper_global_config (id int primary key check (id = 1), auto_translate boolean not null, daily_translation_cap int not null,
  translation_provider text not null, translations_today int not null, translations_reset_date date not null, updated_at timestamptz not null default now());
create table translation_queue (listing_id uuid primary key references listings on delete cascade,
  status text not null check (status in ('pending', 'processing', 'failed', 'done')), attempts int not null default 0, last_error text, updated_at timestamptz not null default now());
create table translation_usage_log (id uuid primary key default gen_random_uuid(), listing_id uuid references listings on delete set null,
  provider text not null check (provider in ('gemini', 'openrouter')), model text not null, input_tokens int not null, output_tokens int not null,
  cost_usd numeric(12, 6) not null, duration_ms int, source text not null check (source in ('retry', 'ingest', 'rescue', 'backfill')), created_at timestamptz not null default now());
grant usage on schema public to service_role; grant all on all tables in schema public to service_role;

insert into scraper_global_config values (1, true, 500, 'openrouter', 39, current_date - 1);
-- 1500 crawled listings of two weeks, the newest 60 with a pending event, plus people's own posts.
insert into listings (source, title, description, category, zone, city, lat, lng, posted_at, expires_at)
  select 'subito', 'Computer ' || n, repeat('Funziona bene. ', 20), 'informatica', 'mestre_marghera', 'venezia', 45.49, 12.24,
    now() - n * interval '13 minutes', now() + interval '20 days' from generate_series(1, 1500) n;
insert into listings (source, title, zone, posted_at, expires_at)
  select 'ugc', 'Post ' || n, 'mestre_marghera', now() - n * interval '1 hour', now() + interval '20 days' from generate_series(1, 5) n;
insert into listing_events (listing_id, created_at) select id, now() - interval '1 hour' from listings where source = 'ugc' or posted_at > now() - interval '790 minutes';
insert into translation_queue select id, 'pending', 9, 'All translation providers failed', now() from listings where source = 'subito';
insert into alerts (user_id, keyword) values (gen_random_uuid(), '电脑'), (gen_random_uuid(), 'computer 7');
