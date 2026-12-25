// Usage: .planning/quick/261225-funnel-admin/browser-check.sh   (starts the database and runs this file)
// Opens /admin/onboarding of a production build in Chromium, as an operator, against a throwaway Postgres behind a local
// PostgREST: first with migration 049 and invented rows, then with an empty table, then without 049, as in production.
// Stand-in: only signing in. The operator check, the read and row level security are the real ones.
import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const { DB_PORT, REST_PORT, JWT_SECRET, SHOTS, PATH, HOME } = process.env;
const API_PORT = 54321; // the address in the placeholder build
const APP_PORT = 3431;
const BASE = `http://127.0.0.1:${APP_PORT}`;
const sql = (input) =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', DB_PORT, '-U', 'postgres', '-d', 'postgres', '-qAtX', '-v', 'ON_ERROR_STOP=1'], {
    input, encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'postgres' }, stdio: ['pipe', 'pipe', 'inherit'],
  }).trim();

const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expires = Math.floor(Date.now() / 1000) + 36_000;
function sign(claims) {
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...claims, exp: expires })}`;
  return `${unsigned}.${createHmac('sha256', JWT_SECRET).update(unsigned).digest('base64url')}`;
}
const SERVICE_KEY = sign({ role: 'service_role' });
const users = new Map();
function session(n, email) {
  const user = { id: `00000000-0000-4000-8000-00000000000${n}`, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const access_token = sign({ sub: user.id, role: 'authenticated', aud: 'authenticated', email });
  users.set(`Bearer ${access_token}`, user);
  return { access_token, token_type: 'bearer', expires_in: 36_000, expires_at: expires, refresh_token: 'none', user };
}
const operator = session(1, 'operator@example.com');
const visitor = session(2, 'visitor@example.com');

/** While set, reads of the counters fail with 500 (`fail`) or wait this long (`delay`). */
const table = { fail: false, delay: 0, reads: 0 };
const api = http.createServer(async (req, res) => {
  if (req.url.startsWith('/auth/v1/')) {
    const user = users.get(req.headers.authorization);
    return res.writeHead(user ? 200 : 401, { 'content-type': 'application/json' }).end(JSON.stringify(user ?? { code: 401 }));
  }
  if (req.url.includes('/onboarding_funnel_daily')) {
    table.reads += 1;
    if (table.delay) await new Promise((resolve) => setTimeout(resolve, table.delay));
    if (table.fail) return res.writeHead(500, { 'content-type': 'application/json' }).end('{"message":"test failure"}');
  }
  const headers = { ...req.headers, host: `127.0.0.1:${REST_PORT}` };
  if (headers.authorization === 'Bearer placeholder') delete headers.authorization;
  // A new connection each time: a kept one may be closed by PostgREST just when it is used again.
  const upstream = http.request({ agent: false, host: '127.0.0.1', port: REST_PORT, method: req.method, path: req.url.replace('/rest/v1', ''), headers }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  upstream.on('error', (error) => {
    console.log(`stand-in: ${error.message}`);
    res.destroy();
  });
  req.pipe(upstream);
});
await new Promise((resolve) => api.listen(API_PORT, '127.0.0.1', resolve));

let failures = 0;
let passes = 0;
function check(name, ok, detail = '') {
  if (ok) passes += 1;
  else failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`);
}
async function schemaHas(exists) {
  sql(`notify pgrst, 'reload schema'`);
  for (let i = 0; i < 100; i += 1) {
    const res = await fetch(`http://127.0.0.1:${REST_PORT}/onboarding_funnel_daily?limit=1`, { headers: { authorization: `Bearer ${SERVICE_KEY}` } });
    if (res.ok === exists) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('PostgREST did not reload');
}

// --- Invented rows: the sample totals of the design, over the last 28 days ------------------------
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
const daysAgo = (n) => {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - n);
  return date.toISOString().slice(0, 10);
};
const [CAP_DAY, JUMP_DAY] = [daysAgo(16), daysAgo(9)];
const SAMPLE = [
  ['start', 'hook', 1120], ['hook', 'how', 760], ['hook', 'preview', 150], ['how', 'weekly', 640], ['how', 'preview', 70],
  ['weekly', 'map', 580], ['weekly', 'preview', 35], ['map', 'favorites', 535], ['map', 'preview', 25],
  ['favorites', 'contact', 380], ['favorites', 'trust', 110], ['favorites', 'preview', 30], ['contact', 'trust', 365],
  ['trust', 'interests', 450], ['trust', 'preview', 12], ['interests', 'mobility', 425], ['interests', 'preview', 10],
  ['mobility', 'city', 405], ['mobility', 'preview', 10], ['city', 'preview', 388], ['preview', 'account', 655],
  ['account', 'alerts', 330], ['account', 'finished', 95], ['account', 'finished_guest', 140], ['alerts', 'finished', 322],
];
const PAID = [
  ...SAMPLE.filter(([, to]) => !to.startsWith('finished')),
  ['account', 'paywall', 95], ['alerts', 'paywall', 318], ['paywall', 'paywall_closed', 200], ['paywall', 'checkout', 90], ['paywall', 'already_subscribed', 40],
];
const goodDays = Array.from({ length: 28 }, (_, i) => daysAgo(i + 1)).filter((day) => day !== CAP_DAY && day !== JUMP_DAY);
const row = (day, version, mode, from, to, runs) => (runs > 0 ? [`('${day}',${version},'${mode}','${from}','${to}',${runs})`] : []);
const spread = (moves, version, mode, days) =>
  moves.flatMap(([from, to, total]) => days.flatMap((day, i) => row(day, version, mode, from, to, Math.floor(total / days.length) + (i < total % days.length ? 1 : 0))));
const seed = [
  ...spread(SAMPLE, 1, 'free', goodDays),
  // Before the days shown, so that jumps can be judged there too.
  ...Array.from({ length: 14 }, (_, i) => row(daysAgo(29 + i), 1, 'free', 'start', 'hook', 41)).flat(),
  ...row(JUMP_DAY, 1, 'free', 'start', 'hook', 214),
  ...row(CAP_DAY, 1, 'free', 'start', 'hook', 43),
  ...row(CAP_DAY, 1, 'free', 'how', 'weekly', 20000),
];
// The older half of the days has version 1, the newer half version 2 with half the runs. No day is a jump.
const paidRows = [...spread(PAID, 1, 'paid', goodDays.slice(13)), ...spread(PAID.map(([f, t, n]) => [f, t, Math.round(n / 2)]), 2, 'paid', goodDays.slice(0, 13))];
sql(`truncate onboarding_funnel_daily; insert into operator_allowlist (email) values ('operator@example.com') on conflict do nothing;
  insert into onboarding_funnel_daily (day, flow_version, mode, from_step, to_step, runs) values ${seed.join(',')};`);
await schemaHas(true);

const log = [];
if (await fetch(BASE).then(() => true, () => false)) throw new Error(`port ${APP_PORT} is in use`);
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(APP_PORT), '-H', '127.0.0.1'], {
  env: { PATH, HOME, NODE_ENV: 'production', SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${API_PORT}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder' },
});
process.on('exit', () => app.kill());
setTimeout(() => {
  console.log('FAIL not finished after 90 s');
  process.exit(1);
}, 90_000).unref();
for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => log.push(String(chunk)));
const browser = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: '127.0.0.1' } } : {});

let leaked = false;
const errors = [];
async function open(path, { who = operator, width = 390, dark = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', serviceWorkers: 'block' });
  if (who) await context.addCookies([{ name: 'sb-127-auth-token', value: `base64-${b64(who)}`, url: BASE }]);
  await context.addInitScript((appearance) => localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: 'zh', appearance })), dark ? 'dark' : 'light');
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  // With service workers blocked, as here, the app's worker registration fails like this on every page.
  page.on('pageerror', (error) => error.message.includes("(reading 'waiting')") || errors.push(`${path}: ${error.message}`));
  page.on('response', async (response) => {
    if (!response.url().startsWith(BASE)) return;
    const body = await response.text().catch(() => '');
    if (body.includes(SERVICE_KEY)) leaked = true;
  });
  await page.goto(BASE + path, { waitUntil: 'load' });
  await page.locator('.animate-pulse').first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const text = (page) => page.locator('main').first().innerText();
const step = (page, name) => page.locator(`[data-step="${name}"]`).innerText().then((value) => value.replace(/\s+/g, ' '));
/** How far anything sticks out to the right of the screen, whichever element scrolls. */
const overflow = (page) => page.evaluate(() => Math.max(...[...document.querySelectorAll('main, main *')].map((el) => el.getBoundingClientRect().right)) - innerWidth);
const shot = async (page, name) => {
  if (!SHOTS) return;
  // The app scrolls inside an element, so the window has to be as high as the content.
  const { width } = page.viewportSize();
  const height = await page.evaluate(() => Math.max(...[...document.querySelectorAll('footer')].map((el) => el.getBoundingClientRect().bottom + (document.scrollingElement?.scrollTop ?? 0))));
  await page.setViewportSize({ width, height: Math.max(900, Math.ceil(height)) });
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
/** Every size in light and dark, at the same time. */
async function everySize(name, path, probe) {
  await Promise.all([360, 390, 1280].flatMap((width) => [false, true].map(async (dark) => {
    const page = await open(path, { width, dark });
    const label = `${name} ${width} ${dark ? 'dark' : 'light'}`;
    const extra = await overflow(page);
    check(`${label}: not wider than the screen`, extra <= 0, extra);
    const small = await page.locator('.funnel-page button, .funnel-page select').evaluateAll((all) => all.filter((el) => el.getBoundingClientRect().height < 44).length);
    check(`${label}: controls are at least 44 px high`, small === 0, small);
    check(`${label}: content`, await probe(page), (await text(page)).slice(0, 300));
    await shot(page, label.replaceAll(' ', '-'));
    await page.context().close();
  })));
}

try {
  for (let i = 0; ; i += 1) {
    if (await fetch(BASE).then(() => true, () => false)) break;
    if (i > 100) throw new Error('the app did not start');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  // --- With 049 and rows -------------------------------------------------------------------------
  await everySize('rows', '/admin/onboarding', async (page) => {
    const all = await text(page);
    return ['有 2 天没有计入', '26 天', '1,120 次', '417 次', '到达「账号」655 次', '开始 214 次'].every((part) => all.includes(part)) && !all.includes('示例');
  });
  const page = await open('/admin/onboarding');
  check('hook as in the design', (await step(page, 'hook')).includes('离开 210 次（19%，±3） 继续 910 次'), await step(page, 'hook'));
  check('account as in the design', (await step(page, 'account')).includes('离开 90 次（14%，±4） 继续 425 次 选「稍后再说」 140 次'), await step(page, 'account'));
  check('the small exit at alerts is not shown directly', (await step(page, 'alerts')).endsWith('离开 少于 10 次') && (await step(page, 'mobility')).includes('离开 10 次'));
  const html = await page.content() + (await (await page.request.get(`${BASE}/admin/onboarding`)).text());
  check('no count of 1 to 9 in what the browser gets', !/"value":[1-9][,}]/.test(html.replaceAll('\\', '')));

  table.delay = 700;
  await page.getByRole('button', { name: `计入 ${Number(JUMP_DAY.slice(5, 7))}月${Number(JUMP_DAY.slice(8))}日` }).click();
  check('skeleton while the next numbers load', await page.getByRole('status', { name: '正在加载' }).isVisible());
  await page.getByText('有 1 天没有计入').waitFor();
  table.delay = 0;
  check('a day counted again', (await text(page)).includes('1,334 次') && page.url().includes(`include=${JUMP_DAY}`));
  await page.getByRole('button', { name: '最近 7 天' }).click();
  await page.waitForFunction(() => /计入的日子\s*7 天/.test(document.querySelector('main').innerText));
  await shot(page, 'seven-days-390');
  check('7 days keep the day counted again', page.url().includes('days=7') && page.url().includes('include='));
  await page.getByRole('button', { name: '付费引导' }).click();
  await page.getByText('还没有数据').waitFor();
  check('no data in the paid mode yet', true);

  table.fail = true;
  await page.getByRole('button', { name: '最近 28 天' }).click();
  await page.getByText('无法加载数据，请重试。').waitFor();
  await shot(page, 'failed-390');
  table.fail = false;
  await page.getByRole('button', { name: '重试' }).click();
  await page.getByText('还没有数据').waitFor();
  check('retry after a failure', true);
  await page.context().close();

  sql(`truncate onboarding_funnel_daily; insert into onboarding_funnel_daily (day, flow_version, mode, from_step, to_step, runs) values ${paidRows.join(',')};`);
  const paid = await open('/admin/onboarding?mode=paid', { width: 360 });
  check('paid: newest version first, with a choice', (await paid.locator('select').inputValue()) === '2' && (await text(paid)).includes('560 次'));
  await paid.locator('select').selectOption('1');
  await paid.waitForFunction(() => document.querySelector('main').innerText.includes('1,120 次'));
  const paywall = await step(paid, 'paywall');
  check('paid: closing the paywall counts as leaving', paywall.includes('到达 413 次') && paywall.includes('离开 283 次'), paywall);
  check('paid: not wider than the screen', (await overflow(paid)) <= 0);
  await shot(paid, 'paid-360');
  await paid.context().close();

  sql(`truncate onboarding_funnel_daily; insert into onboarding_funnel_daily (day, flow_version, mode, from_step, to_step, runs)
    values ${[...row(daysAgo(50), 1, 'free', 'start', 'hook', 300), ...row(daysAgo(50), 1, 'free', 'preview', 'account', 300)].join(',')};`);
  await everySize('old-data', '/admin/onboarding', async (p) => {
    const all = await text(p);
    return all.includes('这段时间没有数据') && !all.includes('还没有数据') && all.includes('到达「账号」300 次');
  });

  // --- Who may see it ----------------------------------------------------------------------------
  table.reads = 0;
  for (const [name, who] of [['signed out', null], ['signed in, not an operator', visitor]]) {
    const res = await fetch(`${BASE}/admin/onboarding`, { redirect: 'manual', headers: who ? { cookie: `sb-127-auth-token=base64-${b64(who)}` } : {} });
    check(`${name}: sent away`, res.status === 307 && new URL(res.headers.get('location'), BASE).pathname === '/', res.status);
  }
  check('nothing read for them', table.reads === 0, table.reads);

  // --- Empty table, then no table ------------------------------------------------------------------
  sql('truncate onboarding_funnel_daily');
  await everySize('empty', '/admin/onboarding', async (p) => (await text(p)).includes('还没有数据'));
  sql(`drop table public.onboarding_funnel_daily, public.marketing_consent_events;
    drop function public.record_onboarding_moves(smallint,text,jsonb), public.set_marketing_consent(uuid,boolean,text,text,text)`);
  await schemaHas(false);
  log.length = 0;
  await everySize('no-table', '/admin/onboarding', async (p) => (await text(p)).includes('统计还没有开启') && (await p.locator('main [role="alert"]').count()) === 0);
  check('no error in the server log without the table', !/funnel|PGRST205|42P01/i.test(log.join('')), log.join('').slice(0, 300));

  await Promise.all(['', '/sources', '/billing', '/runs', '/rejects', '/translation', '/settings'].map(async (path) => {
    const other = await open(`/admin${path}`);
    check(`/admin${path} works without the table`, (await other.locator('main h1, main h2').count()) > 0 && !(await text(other)).includes('Application error'));
    if (path === '') {
      const link = other.locator('main a[href="/admin/onboarding"]');
      const box = await link.boundingBox();
      check('/admin: link of at least 56 px', box.height >= 56, box.height);
      await shot(other, 'dashboard-390');
      await link.click();
      await other.getByText('统计还没有开启').waitFor();
      check('/admin: the link opens the page', true);
    }
    await other.context().close();
  }));

  check('the service key never reached the browser', !leaked);
  check('no script errors', errors.length === 0, errors.join(' | '));
} catch (error) {
  check('ran to the end', false, error.message);
} finally {
  await browser.close();
  app.kill();
  api.close();
}
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
