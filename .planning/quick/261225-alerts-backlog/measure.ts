/**
 * Runs the match-alerts job against a throwaway local Postgres + PostgREST (see SUMMARY.md) and prints calls and time.
 * Pushes go to a local HTTPS server. Refuses any address other than 127.0.0.1.
 * Usage: tsx measure.ts <postgrest port> <postgres port> <scenario> ; scenarios: seed | run | kill:<n calls> | twice
 */
import { execFileSync } from 'node:child_process';
import { createECDH } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';

const [restPort, dbPort, scenario] = process.argv.slice(2);
const root = process.env.CODE_ROOT ?? process.cwd();
const { processPendingListingEvents } = await import(`${root}/lib/alerts/process-events.ts`);
const LATENCY_MS = Number(process.env.LATENCY_MS ?? 40);

const sql = (text: string) =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', dbPort, '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    input: text, encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'postgres' },
  }).trim();

const pushPort = 20_000 + Number(dbPort) % 1000;
const state = () =>
  sql(`select (select string_agg(status || '=' || n, ' ' order by status) from (select status, count(*) n from listing_events group by 1) s)
    || ' | matches=' || (select count(*) from alert_matches)`);

if (scenario === 'seed') {
  const ecdh = createECDH('prime256v1');
  const p256dh = ecdh.generateKeys('base64url');
  const user = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  sql(`
    truncate listings, alerts, push_subscriptions, profiles, user_notification_prefs cascade;
    delete from auth.users;
    insert into auth.users (id) values ('${user(1)}'), ('${user(2)}'), ('${user(3)}');
    insert into profiles (user_id, language) values ('${user(1)}', 'it'), ('${user(2)}', 'zh'), ('${user(3)}', 'en')
      on conflict (user_id) do update set language = excluded.language;
    insert into alerts (user_id, keyword, zone) values
      ('${user(1)}', 'comò', 'mestre_marghera'), ('${user(2)}', '沙发', null), ('${user(3)}', '@city:venice@sofa', null);
    insert into push_subscriptions (user_id, endpoint, p256dh, auth)
      select id, 'https://localhost:${pushPort}/' || id, '${p256dh}', 'AAAAAAAAAAAAAAAAAAAAAA' from auth.users;
    -- 1200 listings over ten days, one every 12 minutes: 1 in 40 a sofa, 1 in 40 a chest of drawers, 1 in 10 not available.
    insert into listings (source, external_id, title, title_en, title_zh, photo_url, external_url, zone, city, status, posted_at, expires_at, content_hash)
      select 'subito', 'x' || i,
        case i % 40 when 0 then 'Divano due posti' when 20 then 'COMO'' antico' when 21 then 'Comò antico' else 'Tavolo ' || i end,
        case i % 40 when 0 then 'Two-seat sofa' else 'Item ' || i end, case i % 40 when 0 then '双人沙发' else '物品' end,
        'https://example.invalid/p.jpg', 'https://example.invalid/' || i, 'mestre_marghera', 'venezia', 'active',
        now() - i * interval '12 minutes', now() + interval '170 days', 'h' || i
      from generate_series(1, 1200) i;
    update listing_events e set created_at = l.posted_at + interval '1 hour' from listings l where l.id = e.listing_id;
    update listings set status = 'expired' where substr(external_id, 2)::int % 400 in (0, 21);
  `);
  console.log('seeded:', state());
  process.exit(0);
}

const pushed: string[] = [];
const tls = { key: readFileSync(process.env.TLS_KEY!), cert: readFileSync(process.env.NODE_EXTRA_CA_CERTS!) };
const server = createServer(tls, (request, response) => {
  pushed.push(request.url!.slice(-1));
  response.writeHead(201).end();
}).listen(pushPort);
const vapid = webpush.generateVAPIDKeys();
Object.assign(process.env, { VAPID_SUBJECT: 'https://localhost', VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey });

const calls: string[] = [];
let longestUrl = 0;
let bytes = 0;
const killAfter = scenario.startsWith('kill:') ? Number(scenario.slice(5)) : Infinity;
const client = () =>
  createClient(`http://127.0.0.1:${restPort}`, 'local', {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const url = String(input).replace('/rest/v1', '');
        if (new URL(url).hostname !== '127.0.0.1') throw new Error('local only');
        calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname.slice(1)}`);
        longestUrl = Math.max(longestUrl, url.length);
        if (calls.length > killAfter) {
          console.log(`killed before call ${calls.length} (${calls.at(-1)}); pushes received: ${pushed.length}; ${state()}`);
          process.exit(0);
        }
        await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
        const headers = new Headers(init?.headers);
        headers.set('Authorization', `Bearer ${process.env.LOCAL_JWT}`);
        const response = await fetch(url, { ...init, headers });
        const body = await response.arrayBuffer();
        bytes += body.byteLength;
        return new Response(response.status === 204 ? null : body, { status: response.status, headers: response.headers });
      },
    },
  });

const started = performance.now();
const results = await Promise.all(
  Array.from({ length: scenario === 'twice' ? 2 : 1 }, () => processPendingListingEvents(client() as never)),
);
const elapsed = Math.round(performance.now() - started);
const tally = Object.entries(Object.groupBy(calls, (call) => call)).map(([call, list]) => `${call} x${list!.length}`);
console.log(JSON.stringify(results));
console.log(`${calls.length} calls, ${elapsed} ms at ${LATENCY_MS} ms added per call, ${Math.round(bytes / 1024)} kB read, longest address ${longestUrl}`);
console.log(tally.join(', '));
console.log(`pushes received per person: ${pushed.sort().join(' ') || 'none'} | ${state()}`);
server.close();
process.exit(0);
