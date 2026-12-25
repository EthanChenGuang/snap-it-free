// Usage: node settings-check.mjs <postgrest port> <postgres port>   (needs LOCAL_JWT_SECRET, and a production build
// made with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 in the working directory)
// Matches in Settings, in Chromium: real app, real /api/ routes, real row level security in a throwaway local
// database (see SUMMARY.md). Only signing in is a stand-in.
import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const [restPort, dbPort] = process.argv.slice(2);
const sql = (input) =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', dbPort, '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    input, encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'postgres' }, stdio: ['pipe', 'pipe', 'ignore'],
  }).trim();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const USER = id(1);
const [SOFA, LAMP, DESK, GONE] = [101, 102, 103, 104].map(id);
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expires = Math.floor(Date.now() / 1000) + 36_000;
const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER, role: 'authenticated', aud: 'authenticated', exp: expires })}`;
const token = `${unsigned}.${createHmac('sha256', process.env.LOCAL_JWT_SECRET).update(unsigned).digest('base64url')}`;
const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'nobody@example.invalid', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };

const proxy = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  if (req.url.startsWith('/auth/v1/')) {
    const known = req.headers.authorization === `Bearer ${token}`;
    return res.writeHead(known ? 200 : 401, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(known ? user : { code: 401 }));
  }
  const headers = { ...req.headers, host: `127.0.0.1:${restPort}` };
  if (headers.authorization !== `Bearer ${token}`) delete headers.authorization;
  const upstream = http.request({ host: '127.0.0.1', port: restPort, method: req.method, path: req.url.replace('/rest/v1', ''), headers }, (answer) => {
    res.writeHead(answer.statusCode, { ...answer.headers, ...cors });
    answer.pipe(res);
  });
  req.pipe(upstream);
});
await new Promise((resolve) => proxy.listen(54399, '127.0.0.1', resolve));

sql(`
  truncate listings, alerts cascade; delete from auth.users;
  insert into auth.users (id) values ('${USER}');
  insert into listings (id, source, external_id, title, title_en, title_zh, photo_url, external_url, zone, city, lat, lng, status, posted_at, expires_at, content_hash)
    select v.id::uuid, 'subito', v.id, v.title, v.en, v.zh, '/icons/icon-192.png', 'https://example.invalid/', v.zone::venice_zone, v.city, v.lat, v.lng, v.status::listing_status, now(), now() + interval '9 days', v.id
    from (values
      ('${SOFA}', 'Divano due posti', 'Two-seat sofa', '双人沙发', 'mestre_marghera', 'venezia', 45.486, 12.245, 'active'),
      ('${LAMP}', 'Lampada da divano', 'Sofa lamp', '沙发灯', null, 'padova', 45.41, 11.88, 'active'),
      ('${DESK}', 'Scrivania', 'Desk', '书桌', null, 'padova', 45.41, 11.88, 'active'),
      ('${GONE}', 'Divano sparito', 'Sofa, gone', '已送出的沙发', null, 'padova', 45.41, 11.88, 'expired')
    ) v(id, title, en, zh, zone, city, lat, lng, status);
  insert into alerts (id, user_id, keyword, zone) values
    ('${id(201)}', '${USER}', 'divano', null), ('${id(202)}', '${USER}', '@city:padova@', null), ('${id(203)}', '${USER}', 'divano', 'mestre_marghera');`);
const setMatches = (...pairs) =>
  sql(`delete from alert_matches; ${pairs.map(([alert, listing], n) => `insert into alert_matches (user_id, alert_id, listing_id, created_at) values ('${USER}', '${id(alert)}', '${listing}', now() - ${n} * interval '1 minute');`).join('')}`);
const unread = () => Number(sql(`select count(*) from alert_matches where read_at is null`));

const BASE = 'http://localhost:3422';
const { PATH, HOME } = process.env;
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3422'], {
  env: { PATH, HOME, NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54399', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder' },
  stdio: 'ignore',
});
const until = async (ok, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await ok().catch(() => false)) return true;
  return false;
};
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
};
const shots = path.dirname(new URL(import.meta.url).pathname);
const browser = await chromium.launch();

async function open(at, language, { signedIn = true, device = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addInitScript((l) => localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: l, appearance: 'light', soundAlerts: false })), language);
  // Headless Chromium has no push service: a stand-in for the device this browser holds.
  if (device) await context.addInitScript((endpoint) => {
    window.device = { endpoint, unsubscribe: async () => ((window.device = null), true) };
    Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => {}, addEventListener() {}, ready: new Promise(() => {}), getRegistration: async () => ({ pushManager: { getSubscription: async () => window.device } }) } });
  }, device);
  const session = { access_token: token, token_type: 'bearer', expires_in: 36_000, expires_at: expires, refresh_token: 'none', user };
  if (signedIn) await context.addCookies([{ name: 'sb-127-auth-token', value: `base64-${b64(session)}`, url: BASE }]);
  const page = await context.newPage();
  const settled = page.waitForResponse((r) => r.url().endsWith('/api/alerts/matches')).catch(() => null);
  await page.goto(BASE + at);
  if (signedIn && at.startsWith('/settings')) await settled;
  await page.waitForTimeout(400);
  return page;
}
const section = (page) => page.locator('#matches');
const badge = async (page) => ((await page.locator('nav a[href="/settings"] span[aria-label]').count()) ? page.locator('nav a[href="/settings"] span[aria-label]').textContent() : '0');
const shot = (page, name) => page.screenshot({ path: path.join(shots, `settings-${name}.jpg`), type: 'jpeg', quality: 45 });
const SEVERAL = [[201, SOFA], [203, SOFA], [201, LAMP], [202, DESK], [201, GONE]];

try {
  await until(async () => (await fetch(`${BASE}/settings`)).ok, 30_000);
  const EXPECTED = {
    zh: ['新匹配', '双人沙发', '沙发灯', '书桌', '帕多瓦'],
    en: ['New matches', 'Two-seat sofa', 'Sofa lamp', 'Desk', 'Padova'],
    it: ['Nuovi match', 'Divano due posti', 'Lampada da divano', 'Scrivania', 'Padova'],
  };
  for (const language of ['zh', 'en', 'it']) {
    const [heading, ...texts] = EXPECTED[language];
    setMatches();
    let page = await open('/settings', language);
    check(`${language} none: no section, no badge`, (await section(page).count()) === 0 && (await badge(page)) === '0');
    if (language === 'zh') await shot(page, 'zh-none');

    setMatches([201, SOFA]);
    page = await open('/settings', language);
    check(`${language} one: one entry, badge 1`, (await section(page).locator('li').count()) === 1 && (await badge(page)) === '1', await badge(page));
    if (language === 'zh') await shot(page, 'zh-one');

    setMatches(...SEVERAL);
    page = await open('/settings', language);
    const text = await section(page).innerText();
    check(`${language} several: 3 listings, badge 3, unavailable one in neither`, (await section(page).locator('li').count()) === 3 && (await badge(page)) === '3', [text, await badge(page)]);
    check(`${language} several: heading, titles and city in the language`, text.toLowerCase().includes(heading.toLowerCase()) && texts.every((t) => text.includes(t)), text);
    check(`${language} several: no raw prefix, nothing wider than the screen`, !text.includes('@') && (await page.evaluate(() => document.documentElement.scrollWidth <= 390)));
    await shot(page, `${language}-several`);
  }

  let page = await open('/settings', 'en');
  await section(page).locator('a').first().click();
  await page.waitForURL(`**/listing/${SOFA}`);
  check('opening a match marks it read for both alerts', await until(async () => unread() === 3), unread());
  await page.goBack();
  check('after going back: 2 entries, badge 2', await until(async () => (await section(page).locator('li').count()) === 2 && (await badge(page)) === '2'));
  for (let left = 2; left > 0; left -= 1) {
    await section(page).locator('a').first().click();
    await page.waitForURL('**/listing/*');
    await page.goBack();
    await until(async () => (await section(page).locator('li').count()) === left - 1);
  }
  check('all opened: no section, no badge, although the unavailable one is still unread',
    (await section(page).count()) === 0 && (await until(async () => (await badge(page)) === '0')) && unread() === 1);

  setMatches([201, LAMP]);
  await open(`/listing/${LAMP}`, 'en');
  check('a listing opened without a match link changes nothing', unread() === 1);
  await open(`/listing/${LAMP}#match`, 'en');
  check('a listing opened from a push marks the match read', await until(async () => unread() === 0));

  setMatches(...SEVERAL);
  await browser.contexts().at(-1).close();
  page = await open('/settings#matches', 'en');
  check('/settings#matches shows the section on screen', await until(async () => {
    const box = await section(page).boundingBox();
    return box !== null && box.y >= 0 && box.y < 500;
  }), await section(page).boundingBox());

  const html = await (await page.context().request.get(`${BASE}/settings`)).text();
  check('the page a worker may store holds no match, also for the signed-in person', !/sofa|divano|沙发|nobody@/i.test(html));

  const DEVICE = 'https://push.example.invalid/device';
  const register = (owner) => sql(`delete from push_subscriptions; insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ('${owner}', '${DEVICE}', 'p', 'a');`);
  const holdsDevice = (p) => p.evaluate(() => Boolean(window.device));
  sql(`insert into auth.users (id) values ('${id(2)}');`);

  register(id(2));
  page = await open('/settings', 'en', { device: DEVICE });
  check('signing in drops a device of somebody else', await until(async () => !(await holdsDevice(page))));

  register(USER);
  page = await open('/settings', 'en', { device: DEVICE });
  await page.waitForTimeout(500);
  check('the own device stays while signed in', await holdsDevice(page));
  await page.getByRole('button', { name: 'Sign out' }).click();
  await until(async () => !(await page.evaluate(() => document.cookie.includes('auth-token'))));
  check('signing out removes the device from the browser and the database',
    !(await holdsDevice(page)) && sql('select count(*) from push_subscriptions') === '0' && !(await page.evaluate(() => document.cookie.includes('auth-token'))));

  page = await open('/settings', 'en');
  const patch = (body) => page.evaluate(([alert, b]) => fetch(`/api/alerts/${alert}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json()), [id(202), body]);
  const edited = await patch({ keyword: 'letto' });
  check('editing the keyword of a city alert keeps the city', edited.alert?.city === 'padova' && edited.alert?.keyword === 'letto' && sql(`select keyword from alerts where id = '${id(202)}'`) === '@city:padova@letto', edited);
  await patch({ enabled: false });
  check('pausing it changes nothing else', sql(`select keyword, enabled from alerts where id = '${id(202)}'`) === '@city:padova@letto|f');

  page = await open('/settings', 'en', { signedIn: false });
  check('visitor: no section, no badge', (await section(page).count()) === 0 && (await badge(page)) === '0');
} finally {
  await browser.close();
  app.kill();
  proxy.close();
}
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
