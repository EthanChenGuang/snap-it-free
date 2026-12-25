/** Runs the real cron route and the real worker step against a local PostgREST with stubbed providers. See SUMMARY.md. */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

const REST = process.argv[2];
assert.match(REST, /^http:\/\/127\.0\.0\.1:/, 'local only');
const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role: 'service_role' })}`;
const jwt = `${unsigned}.${createHmac('sha256', process.env.LOCAL_JWT!).update(unsigned).digest('base64url')}`;
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: REST, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'local', SUPABASE_SERVICE_ROLE_KEY: jwt,
  CRON_SECRET: 'local', OPENROUTER_API_KEY: 'stub', OPENROUTER_FALLBACK_MODEL: 'stub/model', GEMINI_API_KEY: '',
});

let provider: 'works' | 'no credit' = 'no credit';
const asked: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith(REST)) return realFetch(url.replace('/rest/v1', ''), init);
  assert.equal(new URL(url).host, 'openrouter.ai', 'no other host is contacted');
  asked.push(String(init!.body));
  await new Promise((resolve) => setTimeout(resolve, 50));
  if (provider === 'no credit') return new Response('{"error":{"code":402,"message":"Insufficient credits"}}', { status: 402 });
  const content = { title_en: 'Laptop', title_zh: '笔记本电脑', description_en: 'a', description_zh: 'a', category_en: 'a', category_zh: 'a' };
  return Response.json({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 300, completion_tokens: 300 } });
};

async function main() {
const { GET } = await import('../../../app/api/cron/match-alerts/route');
const { createServiceClient } = await import('../../../lib/supabase/service');
const { translateBatch } = await import('../../../scraper/src/translate/ingest');
const db = createServiceClient();
const cron = async () => (await GET(new Request('http://localhost/', { headers: { authorization: 'Bearer local' } }))).json();
const count = async (table: string, filter: (query: any) => any = (query) => query) => {
  const { count: rows, error } = await filter(db.from(table).select('*', { count: 'exact', head: true }));
  assert.equal(error, null);
  return rows as number;
};
const counter = async () => (await db.from('scraper_global_config').select('*').single()).data!.translations_today as number;

const anyListing = (await db.from('listings').select('id').eq('source', 'subito').limit(1).single()).data!.id;
for (const bad of ['a\u0000b', 'a\ud83db']) {
  const { error } = await db.from('listings').update({ title_zh: bad }).eq('id', anyListing);
  console.log('refused text:', error?.code);
  assert.match(error!.code, /^22|^PGRST102$/, 'recognised as refused data');
}

console.log('--- provider without credit');
const broken = await cron();
assert.equal(broken.translation.events.stopped, 'no_provider');
assert.equal(broken.translation.events.wanted, 60);
assert.ok(asked.length <= 8);
assert.equal(await counter(), 0, 'yesterday is over and nothing was charged');
assert.equal(broken.matches, 1, '"computer 7" is matched by its original title');
assert.equal(broken.waiting, 59);
assert.equal(await count('listing_events', (q) => q.eq('status', 'pending')), 59);

console.log('--- provider works again, the scraper translates at the same moment');
provider = 'works';
asked.length = 0;
const { data: old } = await db.from('listings').select('id, source, title, description, category').eq('source', 'subito').order('posted_at').limit(100);
const startedAt = Date.now();
const [good] = await Promise.all([
  cron(),
  translateBatch(db, old!.map(({ id, ...rest }) => ({ listingId: id, ...rest })) as never),
]);
console.log(JSON.stringify(good), `${Date.now() - startedAt} ms`);
assert.equal(good.translation.events.translated, 59);
assert.equal(good.matches, 59, 'every waiting listing reaches the Chinese alert');
assert.equal(good.waiting, 0);
const translated = await count('listings', (q) => q.not('title_zh', 'is', null));
const used = await counter();
assert.equal(used, asked.length);
assert.equal(used, await count('translation_usage_log'));
assert.equal(translated, used);
assert.ok(used <= 500);
assert.equal(await count('translation_queue'), 1500 - translated);
assert.equal(await count('listings', (q) => q.eq('source', 'ugc').not('title_zh', 'is', null)), 0);
assert.ok(!asked.some((body) => body.includes('Post ')));

console.log('--- once more');
const again = await cron();
assert.equal(again.matches, 0);
assert.equal(await count('alert_matches'), 60);
console.log(`ok: ${translated} translated, counter ${used}`);
}
main().catch((error) => { console.error(error); process.exit(1); });
