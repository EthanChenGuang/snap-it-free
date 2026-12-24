// Usage: node sw-check.mjs --old DIR --new DIR [--oldpaid DIR --newpaid DIR] [--out FILE]
//
// Compares production builds in Chromium with the service worker running: what is stored on the device, what the app
// shows offline and on a slow network, what the next person on the device gets, and what an update removes.
// All builds must be made with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399, the paid ones also with
// NEXT_PUBLIC_PAYWALL_ENABLED=true. Everything is local: a front server answers /api/ GET requests with made-up data
// per person, and another one stands in for Supabase, so the pages themselves come from the real app.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: { old: { type: 'string' }, new: { type: 'string' }, oldpaid: { type: 'string' }, newpaid: { type: 'string' }, out: { type: 'string' } },
});
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const STUB = 'http://127.0.0.1:54399';
const PUBLIC_API = ['/api/geo/reverse', '/api/onboarding/summary'];
const id = (tail) => `00000000-0000-4000-8000-${tail.padStart(12, '0')}`;
const LISTING = id('c');
const CONVERSATION = id('d');
const PEOPLE = { A: { user: id('a1'), favorite: id('a2'), own: id('a3') }, B: { user: id('b1'), favorite: id('b2'), own: id('b3') } };

let failures = 0;
let checks = 0;
function check(name, ok, detail) {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n     ${JSON.stringify(detail)}`}`);
}
const same = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), Array.isArray(a) ? { got: a, want: b } : differs(b, a));
const differs = (a, b) => Object.fromEntries(Object.keys(a).filter((p) => a[p] !== b[p]).map((p) => [p, { before: a[p].slice(0, 300), now: b[p].slice(0, 300) }]));

const apiDir = path.join(args.new, 'app/api');
const routes = fs
  .readdirSync(apiDir, { recursive: true })
  .filter((file) => path.basename(file) === 'route.ts' && /export\b[^;=(]*\bGET\b/.test(fs.readFileSync(path.join(apiDir, file), 'utf8')))
  .map((file) => `/api/${path.dirname(file).replace('conversations/[id]', `conversations/${CONVERSATION}`).replace(/\[\w+\]/g, 'x')}`)
  .sort();
const personalApi = routes.filter((route) => !PUBLIC_API.includes(route));

const now = new Date().toISOString();
function apiAnswer(pathname, who) {
  const marker = `person-${who}`;
  const listing = { id: LISTING, title: `Chair of ${marker}`, photoUrl: '/icons/icon-192.png', status: 'active' };
  return {
    '/api/geo/reverse': { label: 'Public place' },
    '/api/favorites': { marker, listingIds: [PEOPLE[who]?.favorite] },
    '/api/alerts': { alerts: [{ id: 'a', keyword: `alert of ${marker}`, zone: null, city: 'venezia', enabled: true, created_at: now }] },
    '/api/messages/conversations': {
      conversations: [{ id: CONVERSATION, listingId: LISTING, role: 'buyer', createdAt: now, listing, lastMessage: { body: `hello from ${marker}`, createdAt: now, senderId: 'x' } }],
    },
    '/api/user/notification-prefs': { marker, dndEnabled: true, quietStart: '21:00', quietEnd: '07:00' },
  }[pathname] ?? { marker };
}

// --- Servers --------------------------------------------------------------------------------------
let network = 'normal'; // 'offline' drops every connection, 'slow' delays /api/ by 11.5 s
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 36_000;
const userOf = (who) => ({ id: PEOPLE[who].user, aud: 'authenticated', role: 'authenticated', email: `person-${who}@example.invalid`, app_metadata: {}, user_metadata: {}, created_at: now });
const tokenOf = (who) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: PEOPLE[who].user, exp, role: 'authenticated', who })}.c2ln`;
const sessionOf = (who) => ({ access_token: tokenOf(who), token_type: 'bearer', expires_in: 36_000, expires_at: exp, refresh_token: 'r', user: userOf(who) });
const row = (listingId, title, extra = {}) => ({
  id: listingId, source: 'subito', title, photo_url: '/icons/icon-192.png', external_url: 'https://example.invalid/', lat: 45.44, lng: 12.33, zone: null,
  city: 'venezia', posted_at: now, expires_at: new Date(Date.now() + 1e9).toISOString(), status: 'active', ...extra,
});
function supabase(url, headers) {
  const token = headers.authorization?.split(' ')[1]?.split('.')[1];
  const who = token ? JSON.parse(Buffer.from(token, 'base64url')).who : undefined;
  const wanted = url.searchParams.get('id') ?? '';
  switch (url.pathname) {
    case '/auth/v1/user':
      return who ? userOf(who) : null;
    case '/rest/v1/rpc/is_operator':
      return Boolean(who);
    case '/rest/v1/listings_public': {
      const ids = wanted.startsWith('in.') ? wanted.slice(4, -1).split(',') : [wanted.startsWith('eq.') ? wanted.slice(3) : LISTING];
      return ids.map((one) => row(one, `Public chair ${one.slice(-2)}`));
    }
    case '/rest/v1/listings':
      if (!who || (wanted && wanted !== `eq.${PEOPLE[who].own}`)) return [];
      return [row(PEOPLE[who].own, `Own chair of person-${who}`, { source: 'ugc', owner_user_id: PEOPLE[who].user, hidden_reason: null, description: 'x' })];
    case '/rest/v1/conversations':
      return who ? [{ id: CONVERSATION, buyer_user_id: PEOPLE[who].user, seller_user_id: 'x', listings: { id: LISTING, title: `Chat of person-${who}`, photo_url: '', status: 'active' } }] : [];
    case '/rest/v1/subscriptions': // Only person A pays.
      return url.searchParams.get('user_id') === `eq.${PEOPLE.A.user}` ? [{ status: 'active', plan: 'monthly', current_period_end: new Date(Date.now() + 1e9).toISOString() }] : [];
    default:
      return [];
  }
}
const servers = [];
const listen = (server, port = 0) =>
  new Promise((resolve) => server.listen(port, '127.0.0.1', () => (servers.push(server), resolve(server.address().port))));

await listen(
  http.createServer((req, res) => {
    if (network === 'offline') return req.socket.destroy();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
    if (req.method === 'OPTIONS') return res.writeHead(204, headers).end();
    const url = new URL(req.url, STUB);
    if (url.pathname === '/auth/v1/logout') return res.writeHead(204, headers).end();
    let body = supabase(url, req.headers);
    if (body === null) return res.writeHead(401, headers).end('{"code":401}');
    if (Array.isArray(body)) headers['content-range'] = `0-${body.length}/${body.length}`;
    if (req.headers.accept?.includes('vnd.pgrst.object')) body = body[0] ?? null;
    return res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
  }),
  54399,
);

const children = [];
async function serve(dir) {
  const probe = http.createServer();
  const port = await new Promise((resolve) => probe.listen(0, '127.0.0.1', () => { const { port: p } = probe.address(); probe.close(() => resolve(p)); }));
  const { PATH, HOME } = process.env;
  children.push(
    spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], {
      cwd: path.resolve(dir),
      env: {
        PATH, HOME, NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: STUB, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder', SUPABASE_SERVICE_ROLE_KEY: 'placeholder',
        NEXT_PUBLIC_PAYWALL_ENABLED: /paid$/.test(dir) ? 'true' : '',
      },
      stdio: 'ignore',
    }),
  );
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(`http://127.0.0.1:${port}/privacy`).then((r) => r.ok, () => false)) return port;
    await sleep(200);
  }
  throw new Error(`${dir} did not start`);
}

/** What the browser talks to. `target` can be switched to another build, as a release does. */
async function front(target) {
  const app = { target, merged: [] };
  const port = await listen(
    http.createServer(async (req, res) => {
      if (network === 'offline') return req.socket.destroy();
      const { pathname } = new URL(req.url, 'http://front');
      const who = /who=(\w)/.exec(req.headers.cookie ?? '')?.[1];
      if (pathname === '/api/favorites/merge') {
        let body = '';
        for await (const chunk of req) body += chunk;
        app.merged.push({ who, body });
        return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
      }
      if (req.method === 'GET' && pathname.startsWith('/api/') && pathname !== '/api/onboarding/summary') {
        if (network === 'slow') await sleep(11_500);
        return res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'private, no-store' }).end(JSON.stringify(apiAnswer(pathname, who)));
      }
      const upstream = http.request({ host: '127.0.0.1', port: app.target, method: req.method, path: req.url, headers: req.headers }, (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      });
      upstream.on('error', () => res.destroy());
      return req.pipe(upstream);
    }),
  );
  app.url = `http://localhost:${port}`;
  return app;
}

// --- Browser --------------------------------------------------------------------------------------
const OPEN_PAGES = ['/', '/favorites', '/messages', '/settings', '/post', '/privacy', '/terms', '/select-location', `/listing/${LISTING}`];
/** For a signed-in person the server also looks for a public listing in Postgres itself, which this check does not have. */
const SIGNED_IN_PAGES = OPEN_PAGES.filter((page) => !page.startsWith('/listing/'));
const PERSONAL_PAGES = ['/post/manage', `/messages/${CONVERSATION}`, `/listing/${PEOPLE.A.own}`, '/admin', '/admin/settings'];
const DIRECT = ['/auth/v1/user', `/rest/v1/conversations?select=*`, '/rest/v1/listings_public?select=*'];
let browser;

async function device(app, who) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'allow' });
  await context.addInitScript(() => localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: 'en', appearance: 'light', soundAlerts: false })));
  const signIn = (next) =>
    context.addCookies([
      { name: 'who', value: next, url: app.url },
      { name: 'sb-127-auth-token', value: `base64-${b64(sessionOf(next))}`, url: app.url },
    ]);
  if (who) await signIn(who);
  const page = await context.newPage();
  const errors = [];
  context.on('weberror', (e) => errors.push(`${new URL(e.page().url()).pathname}: ${e.error().message.slice(0, 200)}`));
  await page.goto(`${app.url}/privacy`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20_000 });
  /**
   * The text of each page, marked <A> when its HTML names person A. Two tabs at a time. Left out, because they depend on
   * the moment: the unread number at the end and the feed's sign that it is loading more.
   */
  const visit = async (list) => {
    const seen = {};
    const todo = [...list];
    await Promise.all(
      [1, 2].map(async () => {
        for (let at = todo.shift(); at; at = todo.shift()) {
          // A new tab each: after an address that does not open, Chromium's error page disturbs the next one.
          const tab = await context.newPage();
          const opened = await open(tab, `${app.url}${at}`).then(() => true, (e) => (process.env.DEBUG && console.log(at, e.message.split('\n')[0]), false));
          if (opened) await sleep(1500);
          // Offline, supabase-js repeats a failed read for about 7 s.
          if (opened && network === 'offline' && at === '/favorites') await tab.getByText('Refreshing').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});
          seen[at] = opened ? (await tab.locator('body').innerText()).replace(/\s+/g, ' ').replace(/ \d+$/, '').replace('sync Refreshing… ', '').trim() : 'does not open';
          if (opened && /person-A/.test(await tab.content())) seen[at] = `<A> ${seen[at]}`;
          await tab.close();
        }
      }),
    );
    return Object.fromEntries(list.map((at) => [at, seen[at]]));
  };
  /** Each answer as the page gets it: the person it belongs to, "public", or "failed". */
  const ask = (list, headers = {}) =>
    page.evaluate(
      async ([paths, h]) =>
        Object.fromEntries(
          await Promise.all(
            paths.map(async (p) => [p, await fetch(p, { headers: h }).then((r) => r.text()).then((t) => /person-\w/.exec(t)?.[0] ?? 'public', () => 'failed')]),
          ),
        ),
      [list, headers],
    );
  const asRsc = (list) => ask(list.map((p) => `${p}?_rsc=check`), { RSC: '1' });
  const asPrefetch = (list) => ask(list.map((p) => `${p}?_rsc=early`), { RSC: '1', 'Next-Router-Prefetch': '1' });
  const direct = (token) => ask(DIRECT.map((p) => STUB + p), { apikey: 'placeholder', authorization: `Bearer ${token}` });
  const stored = () =>
    page.evaluate(async () => {
      const found = [];
      for (const name of await caches.keys()) {
        if (name.includes('precache')) continue;
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          const copy = await cache.match(request, { ignoreVary: true });
          if (!copy) continue; // expired meanwhile
          const text = await copy.text().catch(() => '');
          found.push({ cache: name, url: request.url.replace(location.origin, ''), person: /person-\w/.exec(text)?.[0] ?? null });
        }
      }
      return found;
    });
  const recorded = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const open = indexedDB.open('serwist-expiration');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            if (!open.result.objectStoreNames.contains('cache-entries')) return resolve([]);
            const all = open.result.transaction('cache-entries').objectStore('cache-entries').getAll();
            all.onsuccess = () => { open.result.close(); resolve([...new Set(all.result.map((e) => e.cacheName))]); };
          };
        }),
    );
  const local = () => page.evaluate(() => JSON.stringify(localStorage));
  const signOut = async () => {
    await page.goto(`${app.url}/settings`);
    await page.getByRole('button', { name: /sign out/i }).first().click();
    await page.waitForFunction(() => !document.cookie.includes('auth-token'), null, { timeout: 8000 });
    await sleep(500);
  };
  return { app, context, page, errors, signIn, signOut, visit, ask, asRsc, asPrefetch, direct, stored, recorded, local };
}

/** Retried: after an address that does not open offline, Chromium's own error page can interrupt the next one. */
async function open(page, url) {
  for (let i = 0; ; i += 1) {
    try {
      return await page.goto(url);
    } catch (error) {
      if (i === 2 || !/interrupted/.test(error.message)) throw error;
      await sleep(300);
    }
  }
}
const each = async (devices, run) => Object.fromEntries(await Promise.all(Object.entries(devices).map(async ([name, d]) => [name, await run(d, name)])));
const isOld = (name) => name.startsWith('old');
const short = (list) => [...new Set(list.map((e) => `${e.cache}: ${e.url.replace(/\?.*/, '')}${e.person ? ` <${e.person}>` : ''}`))].sort();
const OLD_CACHES = ['apis', 'others', 'pages-rsc', 'pages-rsc-prefetch', 'cross-origin'];
const result = {};
try {
  const paid = Boolean(args.oldpaid && args.newpaid);
  const [oldPort, newPort, oldPaidPort, newPaidPort] = await Promise.all([args.old, args.new, ...(paid ? [args.oldpaid, args.newpaid] : [])].map(serve));
  browser = await chromium.launch();
  const make = async (spec) => Object.fromEntries(await Promise.all(Object.entries(spec).map(async ([name, [port, who]]) => [name, await device(await front(port), who)])));
  // `Direct`: person B signs in while A still is. `Between`: A signs out first.
  const shared = await make({ oldDirect: [oldPort, 'A'], newDirect: [newPort, 'A'], oldBetween: [oldPort, 'A'], newBetween: [newPort, 'A'] });
  const { update, oldMerge, newMerge, ...guests } = await make({ oldMerge: [oldPort, 'A'], newMerge: [newPort, 'A'], update: [oldPort, 'A'], old: [oldPort, null], new: [newPort, null] });
  const paying = paid ? await make({ oldPaidA: [oldPaidPort, 'A'], newPaidA: [newPaidPort, 'A'], oldPaidGuest: [oldPaidPort, null], newPaidGuest: [newPaidPort, null] }) : {};
  await each(guests, (d) => d.page.evaluate((favorite) => localStorage.setItem('shoumanwu_favorites', JSON.stringify([favorite])), LISTING));

  // --- Online
  const [online, guestOnline, , paidOnline, merged] = await Promise.all([
    each(shared, async (d) => {
      const texts = await d.visit([...PERSONAL_PAGES, ...SIGNED_IN_PAGES]);
      const answers = { ...(await d.asRsc(PERSONAL_PAGES)), ...(await d.asPrefetch(PERSONAL_PAGES)), ...(await d.direct(tokenOf('A'))) };
      const kept = await d.stored();
      return { texts, answers: { ...answers, ...(await d.ask(routes)) }, kept: [...kept, ...(await d.stored())] };
    }),
    each(guests, (d) => d.visit(OPEN_PAGES)),
    (async () => {
      await update.visit(['/post/manage', '/messages']);
      await update.asRsc(PERSONAL_PAGES);
      await update.asPrefetch(PERSONAL_PAGES);
      await update.direct(tokenOf('A'));
      await update.ask(routes);
    })(),
    each(paying, (d) => d.visit(['/', '/favorites', '/privacy'])),
    // Person B signs in while A still is, with a working connection.
    each({ oldMerge, newMerge }, async (d, name) => {
      await d.visit(['/favorites']);
      // In the old build, whether A's ids are still on the device depends on which request ended last; see `tracesOfA`.
      // Assume they are. The new build never puts them there.
      if (isOld(name)) await d.page.evaluate((ids) => localStorage.setItem('shoumanwu_favorites', ids), JSON.stringify([PEOPLE.A.favorite]));
      await d.signIn('B');
      await d.visit(['/privacy']);
      return d.app.merged.filter((m) => m.who === 'B' && m.body.includes(PEOPLE.A.favorite)).length;
    }),
  ]);
  await sleep(500);
  result.errors = Object.fromEntries(Object.entries({ ...shared, ...guests, ...paying }).map(([name, d]) => [name, [...new Set(d.errors)]]));
  const personalAnswers = [...PERSONAL_PAGES.map((p) => `${p}?_rsc=check`), ...DIRECT.slice(0, 2).map((p) => STUB + p), ...personalApi];
  for (const [name, { answers }] of Object.entries(online)) {
    const wrong = personalAnswers.filter((p) => answers[p] !== 'person-A');
    // The admin overview has no name in it; that it opened is enough.
    check(`${name}: online, everything personal answers for person A`, wrong.every((p) => p.startsWith('/admin?')), wrong);
  }
  same('online, person A sees the same in both builds', online.newDirect.texts, online.oldDirect.texts);
  same('online, a signed-out visitor sees the same in both builds', guestOnline.new, guestOnline.old);
  result.storedBefore = short(online.oldDirect.kept);
  result.storedNow = short(online.newDirect.kept);
  const mine = (list) => short(list.filter((e) => e.person));
  const isPrivate = (e) => /\/admin|\/post\/manage|^\/messages\/|\/rest\/v1|\/auth\/v1/.test(e.url) || (e.url.startsWith('/api/') && !PUBLIC_API.includes(e.url.split('?')[0]));
  check('old build: personal pages, their RSC and direct Supabase answers are stored (the reported problem)', ['others', 'pages-rsc', 'cross-origin', 'apis'].every((c) => mine(online.oldDirect.kept).some((e) => e.startsWith(`${c}:`))), mine(online.oldDirect.kept));
  for (const name of ['newDirect', 'newBetween']) {
    same(`${name}: nothing stored names a person`, mine(online[name].kept), []);
    same(`${name}: no personal address, admin page or Supabase answer is stored`, short(online[name].kept.filter(isPrivate)), []);
    same(`${name}: no listing page is stored for a signed-in person`, short(online[name].kept.filter((e) => e.url.startsWith('/listing/'))), []);
  }
  if (paid) {
    const kept = await each(paying, (d) => d.stored());
    const feed = (name) => kept[name].some((e) => new URL(e.url, 'http://x').pathname === '/' && !e.cache.includes('precache'));
    check('paid, old build: the feed of a subscriber is stored', feed('oldPaidA'), short(kept.oldPaidA));
    check('paid, new build: the feed of a subscriber is not stored, the locked one of a guest is', !feed('newPaidA') && feed('newPaidGuest'), { A: short(kept.newPaidA), guest: short(kept.newPaidGuest) });
    same('paid, online: a subscriber sees the same in both builds', paidOnline.newPaidA, paidOnline.oldPaidA);
  }

  // --- An update on a device that holds old copies
  const before = { caches: [...new Set((await update.stored()).map((e) => e.cache))], recorded: await update.recorded() };
  update.app.target = newPort;
  await update.page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await sleep(3500);
  const after = { kept: mine(await update.stored()), caches: [...new Set((await update.stored()).map((e) => e.cache))], recorded: await update.recorded() };
  check('update: the device held old copies and their list', OLD_CACHES.every((c) => before.caches.includes(c) && before.recorded.includes(c)), before);
  check('update: all are gone when the new worker takes over, without reopening the app', after.kept.length === 0 && !OLD_CACHES.some((c) => after.caches.includes(c) || after.recorded.includes(c)), after);

  // --- Person B on the device of person A, first offline, then slow
  await each(shared, async (d, name) => {
    if (name.endsWith('Between')) await d.signOut();
    await d.page.goto('about:blank');
    await d.context.clearCookies();
    d.app.merged.length = 0;
  });
  // What a signed-out visitor, and a person who stays signed in, see without a network.
  network = 'offline';
  await each(shared, (d) => d.signIn('B'));
  const [offline, guestOffline, paidOffline] = await Promise.all([
    each(shared, async (d) => {
      const texts = await d.visit([...PERSONAL_PAGES, ...SIGNED_IN_PAGES]);
      await open(d.page, `${d.app.url}/privacy`);
      return {
        texts,
        answers: { ...(await d.asRsc(PERSONAL_PAGES)), ...(await d.asPrefetch(PERSONAL_PAGES)), ...(await d.direct(tokenOf('B'))), ...(await d.ask(routes)) },
        local: await d.local(),
      };
    }),
    each(guests, (d) => d.visit(OPEN_PAGES)),
    each(paying, (d) => d.visit(['/', '/favorites', '/privacy'])),
  ]);
  const traces = ({ texts, answers, local }) => [
    ...Object.entries(texts).filter(([, t]) => /person-A|<A>/.test(t)).map(([p]) => `page ${p}`),
    ...Object.entries(answers).filter(([, a]) => a === 'person-A').map(([p]) => p.replace(STUB, 'supabase ')),
    ...(local.includes(PEOPLE.A.favorite) ? ['favourite id of A on the device'] : []),
  ];
  result.tracesOfA = Object.fromEntries(Object.entries(offline).map(([name, seen]) => [name, traces(seen)]));
  for (const name of Object.keys(shared)) {
    if (isOld(name)) check(`${name}: offline, person B gets data of person A`, traces(offline[name]).length > 0, offline[name]);
    else same(`${name}: offline, person B finds no trace of person A`, traces(offline[name]), []);
  }
  for (const name of ['newDirect', 'newBetween']) {
    const replayed = personalAnswers.filter((p) => offline[name].answers[p] !== 'failed');
    same(`${name}: offline, every personal address fails`, replayed, []);
    same(`${name}: offline, the public /api/ routes answer`, PUBLIC_API.map((p) => offline[name].answers[p]), ['public', 'public']);
    check(`${name}: offline, favourites show the error with its button`, /Could not load favorites. Try again. Retry/.test(offline[name].texts['/favorites']), offline[name].texts['/favorites']);
  }
  result.guestOffline = guestOffline.new;
  result.guestOfflineDiffers = differs(guestOffline.old, guestOffline.new);
  result.signedInOfflineDiffers = differs(offline.oldDirect.texts, offline.newDirect.texts);
  if (paid) result.paidOffline = { subscriber: differs(paidOffline.oldPaidA, paidOffline.newPaidA), guest: differs(paidOffline.oldPaidGuest, paidOffline.newPaidGuest) };
  check('offline, a signed-out visitor gets an error for the favourites instead of the list', /Could not load favorites/.test(guestOffline.new['/favorites']), guestOffline.new['/favorites']);
  same('offline, a signed-out visitor sees everything else as before', Object.keys(result.guestOfflineDiffers).filter((p) => p !== '/favorites'), []);

  // The connection returns: the favourites come back by themselves, and nothing of A is added to the account of B.
  await each(shared, (d) => d.page.goto(`${d.app.url}/favorites`).catch(() => {}));
  network = 'normal';
  await each(shared, (d) => d.page.evaluate(() => window.dispatchEvent(new Event('online'))));
  await sleep(2500);
  for (const name of ['newDirect', 'newBetween']) {
    const shown = (await shared[name].page.locator('body').innerText()).replace(/\s+/g, ' ');
    check(`${name}: online again, the favourites of person B appear without a tap`, shown.includes('Public chair b2') && !shown.includes('a2'), shown);
  }
  check('old build: favourites of person A are added to the account of person B', merged.oldMerge > 0, merged);
  check('new build: they are not', merged.newMerge === 0, merged);

  network = 'slow';
  const sample = ['/api/geo/reverse', '/api/favorites', '/api/subscription', '/api/user/notification-prefs'];
  const slow = await each({ newDirect: shared.newDirect, newBetween: shared.newBetween }, (d) => d.ask(sample));
  for (const name of Object.keys(slow)) same(`${name}: slow, person B waits and gets their own`, sample.slice(1).map((p) => slow[name][p]), ['person-B', 'person-B', 'person-B']);
} catch (error) {
  failures += 1;
  console.log(`STOPPED ${error.stack}`);
} finally {
  await browser?.close();
  for (const child of children) child.kill('SIGTERM');
  for (const server of servers) { server.closeAllConnections(); server.close(); }
}
if (args.out) fs.writeFileSync(args.out, JSON.stringify(result, null, 1));
console.log(`${checks - failures} of ${checks} pass`);
process.exitCode = failures ? 1 : 0;
