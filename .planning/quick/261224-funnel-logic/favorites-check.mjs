// Usage: node favorites-check.mjs --build DIR [--only NAME]
//
// Do favourites reach the right account, whatever the timing? Real app and real /api/ routes of a production build in
// Chromium; only Supabase is a local stand-in, which can be slow or refuse, per person. The build must be made with
// NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399. It also prints how many requests a visit and a like take. Do not run it next to other work: it measures timing.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: { build: { type: 'string' }, only: { type: 'string' } } });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const DELAYS = [0, 150, 400, 700, 1000];
const LANDINGS = ['/', '/favorites', '/settings'];
const REPEATS = 2;

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [CHAIR, LAMP] = [uuid(101), uuid(102)];
const GONE = uuid(999);

// --- Stand-in for Supabase ------------------------------------------------------------------------
/** Per person: what the account holds, how slow it is, which methods it refuses, whether a session can be renewed. */
const accounts = new Map();
let people = 0;
function person() {
  const id = uuid((people += 1));
  const account = { id, favorites: new Set(), delay: 0, refuse: new Set(), renew: true, calls: 0 };
  accounts.set(id, account);
  return account;
}
const now = new Date().toISOString();
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const userOf = (id) => ({ id, aud: 'authenticated', role: 'authenticated', email: 'nobody@example.invalid', app_metadata: {}, user_metadata: {}, created_at: now });
function sessionOf(id, seconds = 36_000) {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated' })}.c2ln`, token_type: 'bearer', expires_in: seconds, expires_at: exp, refresh_token: id, user: userOf(id) };
}
const listing = (id, title) => ({
  id, source: 'subito', title, photo_url: '/icons/icon-192.png', external_url: 'https://example.invalid/', lat: 45.44, lng: 12.33, zone: null, city: 'venezia',
  posted_at: now, expires_at: new Date(Date.now() + 1e9).toISOString(), status: 'active',
});
const LISTINGS = [listing(CHAIR, 'Chair'), listing(LAMP, 'Lamp')];

const stub = http.createServer(async (req, res) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
  if (req.method === 'OPTIONS') return res.writeHead(204, headers).end();
  let text = '';
  for await (const chunk of req) text += chunk;
  const reply = (status, body) => res.writeHead(status, headers).end(status === 204 || req.method === 'HEAD' ? undefined : JSON.stringify(body));
  const url = new URL(req.url, 'http://stub');
  const claims = req.headers.authorization?.split(' ')[1]?.split('.')[1];
  const account = claims ? accounts.get(JSON.parse(Buffer.from(claims, 'base64url')).sub) : undefined;
  if (url.pathname === '/auth/v1/logout') return reply(204);
  if (url.pathname === '/auth/v1/token') {
    const { refresh_token: id } = JSON.parse(text);
    return accounts.get(id)?.renew ? reply(200, sessionOf(id)) : reply(503, { message: 'unavailable' });
  }
  if (url.pathname === '/auth/v1/user') return account ? reply(200, userOf(account.id)) : reply(401, { code: 401 });
  if (url.pathname === '/rest/v1/user_favorites') {
    if (!account) return reply(401, { message: 'no user' });
    account.calls += 1;
    await sleep(account.delay);
    if (account.refuse.has(req.method)) return reply(500, { message: 'refused', code: 'XX000' });
    if (req.method === 'GET') return reply(200, [...account.favorites].map((id) => ({ listing_id: id })));
    if (req.method === 'DELETE') {
      account.favorites.delete(url.searchParams.get('listing_id').slice(3));
      return reply(204);
    }
    const rows = [JSON.parse(text)].flat();
    if (rows.some((r) => r.user_id !== account.id)) return reply(403, { message: 'rls', code: '42501' });
    if (rows.some((r) => r.listing_id === GONE)) return reply(409, { message: 'violates foreign key constraint', code: '23503' });
    for (const r of rows) account.favorites.add(r.listing_id);
    return reply(201, null);
  }
  if (url.pathname === '/rest/v1/listings') {
    return reply(200, (url.searchParams.get('id')?.match(/[0-9a-f-]{36}/g) ?? []).filter((id) => id !== GONE).map((id) => ({ id })));
  }
  if (url.pathname === '/rest/v1/listings_public') {
    const ids = url.searchParams.get('id')?.match(/[0-9a-f-]{36}/g);
    headers['content-range'] = '0-2/2';
    return reply(200, LISTINGS.filter((l) => !ids || ids.includes(l.id)));
  }
  return reply(200, []);
});
await new Promise((resolve) => stub.listen(54399, '127.0.0.1', resolve));

// --- App and browser ------------------------------------------------------------------------------
const PORT = 3421;
const { PATH, HOME } = process.env;
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], {
  cwd: path.resolve(args.build),
  env: { PATH, HOME, NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54399', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder', SUPABASE_SERVICE_ROLE_KEY: 'placeholder' },
  stdio: 'ignore',
});
const BASE = `http://localhost:${PORT}`;
const NOT_YET = 'not in your account yet';

async function device(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addInitScript(() => localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: 'en', appearance: 'light', soundAlerts: false })));
  // The session cookie is set directly: how a person signs in does not matter here.
  const signIn = (account, seconds) => context.addCookies([{ name: 'sb-127-auth-token', value: `base64-${b64(sessionOf(account.id, seconds))}`, url: BASE }]);
  const tab = async (at) => {
    const page = await context.newPage();
    await page.goto(BASE + at);
    return page;
  };
  const heart = (page, title) => page.locator('article', { hasText: title }).locator('button[aria-pressed]');
  const tap = async (page, title, pressed = 'true') => {
    // While the feed fades from the first listings to the full list, a card is there twice.
    await until(async () => (await heart(page, title).count()) === 1);
    await heart(page, title).click();
    await page.waitForFunction(
      ([t, want]) => [...document.querySelectorAll('article')].find((a) => a.textContent.includes(t))?.querySelector('button[aria-pressed]')?.getAttribute('aria-pressed') === want,
      [title, pressed],
    );
  };
  const pressed = async (page) => {
    await until(async () => (await heart(page, 'Chair').count()) === 1);
    return page.locator('article button[aria-pressed="true"]').count();
  };
  const guestLikes = async (title = 'Chair') => {
    const page = await tab('/');
    await tap(page, title);
    await page.close();
  };
  const signOut = async () => {
    const page = await tab('/settings');
    await page.getByRole('button', { name: /sign out/i }).first().click();
    await page.waitForFunction(() => !document.cookie.includes('auth-token'));
    await sleep(300);
    await page.close();
  };
  const held = () => tab('/privacy').then(async (page) => {
    const text = await page.evaluate(() => JSON.stringify(localStorage));
    await page.close();
    return text;
  });
  return { context, signIn, signOut, tab, tap, pressed, guestLikes, held };
}
/** Waits until `ok` holds, at most `ms`; returns whether it did. */
async function until(ok, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await ok()) return true;
  return false;
}
const has = (account, id = CHAIR) => () => account.favorites.has(id);

const cases = {};
for (const landing of LANDINGS) {
  for (const delay of DELAYS) {
    for (let i = 1; i <= REPEATS; i += 1) {
      cases[`timing ${landing} ${delay} ms #${i}`] = async (d) => {
        const a = person();
        a.delay = delay;
        await d.guestLikes();
        await d.signIn(a);
        await d.tab(landing);
        return [['the guest\'s item reaches the account', await until(has(a))]];
      };
    }
  }
}
Object.assign(cases, {
  async 'failed merge, then a new visit'(d) {
    const a = person();
    a.refuse.add('POST');
    await d.guestLikes();
    await d.signIn(a);
    const page = await d.tab('/');
    await sleep(1500);
    const shown = await d.pressed(page);
    a.refuse.clear();
    await d.tab('/');
    return [['the item stays on the screen', shown === 1], ['and reaches the account later', await until(has(a))]];
  },
  async 'reload in the middle'(d) {
    const a = person();
    a.delay = 1000;
    await d.guestLikes();
    await d.signIn(a);
    const page = await d.tab('/');
    const reached = [];
    for (const wait of [200, 500, 800]) {
      await sleep(wait);
      await page.reload();
    }
    reached.push(['the item reaches the account', await until(has(a))]);
    return reached;
  },
  async 'two tabs at once'(d) {
    const a = person();
    a.delay = 400;
    await d.guestLikes();
    await d.signIn(a);
    const [one, two] = await Promise.all([d.tab('/'), d.tab('/')]);
    const reached = await until(has(a));
    await sleep(1500);
    const shown = [await d.pressed(one), await d.pressed(two)];
    await d.tap(one, 'Lamp');
    await until(has(a, LAMP));
    await sleep(1500);
    return [['the item reaches the account', reached], ['both tabs show it', shown.every((n) => n === 1)], ['a like in one tab is kept in the other', (await d.pressed(two)) === 2]];
  },
  async 'refused like, sign-out, other person, return'(d) {
    const [a, b] = [person(), person()];
    a.refuse.add('POST');
    await d.signIn(a);
    const page = await d.tab('/');
    await sleep(800);
    await d.tap(page, 'Chair');
    const told = await until(async () => (await page.locator('body').innerText()).includes(NOT_YET), 3000);
    await page.close();
    await d.signOut();
    const guest = await d.tab('/');
    await sleep(500);
    const guestSees = await d.pressed(guest);
    await guest.close();
    await d.signIn(b);
    const other = await d.tab('/');
    await sleep(1500);
    const otherSees = await d.pressed(other);
    await other.close();
    await d.signOut();
    a.refuse.clear();
    await d.signIn(a);
    await d.tab('/settings');
    return [
      ['the person is told', told], ['not shown while signed out', guestSees === 0], ['not shown to the other person', otherSees === 0],
      ['not in the other account', b.favorites.size === 0], ['in the own account after returning', await until(has(a))],
    ];
  },
  async 'session cannot be renewed'(d) {
    const a = person();
    a.refuse.add('POST');
    await d.signIn(a);
    const page = await d.tab('/');
    await sleep(800);
    await d.tap(page, 'Chair');
    await sleep(500);
    await page.close();
    a.renew = false;
    await d.signIn(a, -60);
    const expired = await d.tab('/');
    await sleep(40_000); // supabase-js tries for about 30 s before it reports the failure
    await expired.close();
    a.renew = true;
    a.refuse.clear();
    await d.signIn(a);
    await d.tab('/settings');
    return [['an unsent item survives and reaches the account', await until(has(a))]];
  },
  async 'list cannot be read, like, other person'(d) {
    const [a, b] = [person(), person()];
    a.refuse.add('GET').add('POST');
    await d.signIn(a);
    const page = await d.tab('/');
    await sleep(800);
    await d.tap(page, 'Chair');
    await sleep(500);
    await page.close();
    await d.signOut();
    await d.signIn(b);
    await d.tab('/settings');
    await sleep(1500);
    return [['the item is not in the account of the next person', b.favorites.size === 0]];
  },
  async 'a listing that no longer exists'(d) {
    const a = person();
    await d.guestLikes();
    const page = await d.tab('/privacy');
    await page.evaluate((gone) => localStorage.setItem('shoumanwu_favorites', JSON.stringify([gone, ...JSON.parse(localStorage.getItem('shoumanwu_favorites'))])), GONE);
    await page.close();
    await d.signIn(a);
    await d.tab('/settings');
    const reached = await until(has(a));
    await sleep(500);
    return [['the others reach the account', reached], ['it is not kept for good', !(await d.held()).includes(GONE)]];
  },
  async 'refused removal'(d) {
    const a = person();
    a.favorites.add(CHAIR);
    a.refuse.add('DELETE');
    await d.signIn(a);
    const page = await d.tab('/');
    await until(async () => (await d.pressed(page)) === 1);
    await d.tap(page, 'Chair', 'false');
    await sleep(500);
    a.refuse.clear();
    await page.reload();
    return [['the item leaves the account later', await until(async () => !a.favorites.has(CHAIR))]];
  },
});

const costs = {};
Object.assign(cases, {
  async 'two quick taps'(d) {
    const a = person();
    a.delay = 400;
    await d.signIn(a);
    const page = await d.tab('/');
    await sleep(1500);
    let told = false;
    await d.tap(page, 'Chair');
    await d.tap(page, 'Chair', 'false');
    let red = false;
    for (let i = 0; i < 30; i += 1) {
      await sleep(100);
      told ||= (await page.locator('body').innerText()).includes(NOT_YET);
      red ||= (await d.pressed(page)) > 0;
    }
    return [['no false message', !told], ['the heart does not turn red again', !red], ['not in the account', !a.favorites.has(CHAIR)]];
  },
  async 'like here, taken back in another tab'(d) {
    const a = person();
    a.delay = 800;
    await d.signIn(a);
    const [one, two] = await Promise.all([d.tab('/'), d.tab('/')]);
    await sleep(2500);
    await d.tap(one, 'Chair');
    await two.waitForFunction(() => document.querySelector('article button[aria-pressed="true"]'));
    await d.tap(two, 'Chair', 'false');
    await sleep(4000);
    return [['not in the account', !a.favorites.has(CHAIR)], ['neither tab shows it', (await d.pressed(one)) === 0 && (await d.pressed(two)) === 0]];
  },
  async 'favourites opened from the tab bar'(d) {
    const a = person();
    await d.signIn(a);
    const page = await d.tab('/');
    await sleep(1500);
    a.favorites.add(LAMP); // on another device
    await page.locator('a[href="/favorites"]').first().click();
    await page.waitForURL(/favorites/);
    return [['show what another device added', await until(async () => (await page.locator('article', { hasText: 'Lamp' }).count()) === 1 && (await page.locator('article').count()) === 1)]];
  },
  async '100 guest items, one gone, 250 ms per database call'(d) {
    const a = person();
    a.delay = 250;
    const page = await d.tab('/privacy');
    await page.evaluate((ids) => localStorage.setItem('shoumanwu_favorites', JSON.stringify(ids)), [...Array.from({ length: 99 }, (_, n) => uuid(2000 + n)), GONE]);
    await page.close();
    await d.signIn(a);
    await d.tab('/settings');
    const all = await until(() => a.favorites.size === 99, 12_000);
    await sleep(500);
    return [['all others arrive on the first visit', all], [`with few database calls (at most 3)`, a.calls <= 3], ['nothing is left on the device', !/0000000020\d\d/.test(await d.held())]];
  },
  async 'device full'(d) {
    const a = person();
    await d.signIn(a);
    const page = await d.tab('/');
    await sleep(1500);
    await page.evaluate(() => (Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }));
    await d.tap(page, 'Chair');
    return [['a like reaches the account', await until(has(a))]];
  },
  async 'requests'(d) {
    const a = person();
    await d.signIn(a);
    const page = await d.context.newPage();
    let app = 0;
    page.on('request', (r) => (app += r.url().includes('/api/favorites') ? 1 : 0));
    const measure = async (what, act) => {
      app = 0;
      a.calls = 0;
      await act();
      await sleep(2000);
      costs[what] = `${app} to the app, ${a.calls} to the favourites table`;
    };
    await measure('open the feed', () => page.goto(`${BASE}/`));
    await measure('one like', () => d.tap(page, 'Chair'));
    await measure('one removal', () => d.tap(page, 'Chair', 'false'));
    await measure('favourites from the tab bar', () => page.locator('a[href="/favorites"]').first().click());
    await measure('open the favourites address', () => page.goto(`${BASE}/favorites`));
    await measure('open the settings', () => page.goto(`${BASE}/settings`));
    return [];
  },
});

let failures = 0;
let checks = 0;
const summary = {};
try {
  for (let i = 0; i < 100 && !(await fetch(`${BASE}/privacy`).then((r) => r.ok, () => false)); i += 1) await sleep(200);
  const browser = await chromium.launch();
  const todo = Object.entries(cases).filter(([name]) => !args.only || name.includes(args.only));
  await Promise.all(
    [1, 2, 3].map(async () => {
      for (let next = todo.shift(); next; next = todo.shift()) {
        const [name, run] = next;
        const d = await device(browser);
        const results = await run(d).catch((error) => [[`stopped: ${error.message.split('\n')[0]}`, false]]);
        for (const [what, ok] of results) {
          checks += 1;
          if (!ok) failures += 1;
          const group = name.replace(/ #\d+$/, '');
          summary[`${group}: ${what}`] = [...(summary[`${group}: ${what}`] ?? []), ok];
        }
        await d.context.close();
      }
    }),
  );
  await browser.close();
} finally {
  app.kill('SIGTERM');
  stub.closeAllConnections();
  stub.close();
}
for (const [what, oks] of Object.entries(summary)) console.log(`${oks.every(Boolean) ? 'PASS' : 'FAIL'} ${what} (${oks.filter(Boolean).length} of ${oks.length})`);
for (const [what, cost] of Object.entries(costs)) console.log(`COST ${what}: ${cost}`);
console.log(`${checks - failures} of ${checks} pass`);
process.exitCode = failures ? 1 : 0;
