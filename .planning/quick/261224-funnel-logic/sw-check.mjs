// Usage: node sw-check.mjs --old DIR --new DIR [--out FILE]
//
// Compares two production builds in Chromium with the service worker running: what it stores, what the app shows
// offline and on a slow network, what the next person on the device gets, and what an update removes.
// Both builds must be made with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399. Everything is local: a front server
// answers /api/ GET requests with made-up data per person, and another one stands in for Supabase.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: { old: { type: 'string' }, new: { type: 'string' }, out: { type: 'string' } } });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PUBLIC = ['/api/geo/reverse', '/api/onboarding/summary'];
const LISTING = '00000000-0000-4000-8000-00000000000c';
const CONVERSATION = '00000000-0000-4000-8000-00000000000d';

let failures = 0;
let checks = 0;
function check(name, ok, detail) {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n     ${JSON.stringify(detail)}`}`);
}

// Every GET route of the new build, with a value for its parameters.
const apiDir = path.join(args.new, 'app/api');
const routes = fs
  .readdirSync(apiDir, { recursive: true })
  .filter((file) => path.basename(file) === 'route.ts' && /export\b[^;=(]*\bGET\b/.test(fs.readFileSync(path.join(apiDir, file), 'utf8')))
  .map((file) => `/api/${path.dirname(file).replace('conversations/[id]', `conversations/${CONVERSATION}`).replace(/\[\w+\]/g, 'x')}`)
  .sort();
const personal = routes.filter((route) => !PUBLIC.includes(route));

const now = new Date().toISOString();
function answerFor(pathname, who) {
  const marker = `person-${who}`;
  const listing = { id: LISTING, title: `Chair of ${marker}`, photoUrl: '/icons/icon-192.png', status: 'active' };
  return {
    '/api/geo/reverse': { label: 'Public place' },
    '/api/onboarding/summary': { generatedAt: 0, error: 'none' },
    '/api/favorites': { marker, listingIds: [LISTING] },
    '/api/alerts': { alerts: [{ id: 'a', keyword: `alert of ${marker}`, zone: null, city: 'venezia', enabled: true, created_at: now }] },
    '/api/messages/conversations': {
      conversations: [{ id: CONVERSATION, listingId: LISTING, role: 'buyer', createdAt: now, listing, lastMessage: { body: `hello from ${marker}`, createdAt: now, senderId: 'x' } }],
    },
    '/api/user/notification-prefs': { marker, dndEnabled: true, quietStart: '21:00', quietEnd: '07:00' },
  }[pathname] ?? { marker };
}

// --- Servers --------------------------------------------------------------------------------------
let network = 'normal'; // 'offline' drops every connection, 'slow' delays /api/ by 11.5 s
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'nobody@example.invalid', app_metadata: {}, user_metadata: {}, created_at: now };
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 36_000;
const session = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp, role: 'authenticated' })}.c2ln`, token_type: 'bearer', expires_in: 36_000, expires_at: exp, refresh_token: 'r', user };
const LISTING_ROW = {
  id: LISTING, source: 'subito', title: 'Wooden chair', photo_url: '/icons/icon-192.png', external_url: 'https://example.invalid/', lat: 45.44, lng: 12.33,
  zone: 'Venezia', city: 'venezia', posted_at: now, expires_at: new Date(Date.now() + 1e9).toISOString(), status: 'active',
};
const servers = [];
const listen = (server, port = 0) =>
  new Promise((resolve) => server.listen(port, '127.0.0.1', () => (servers.push(server), resolve(server.address().port))));

await listen(
  http.createServer((req, res) => {
    if (network === 'offline') return req.socket.destroy();
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
    if (req.method === 'OPTIONS') return res.writeHead(204, headers).end();
    const { pathname } = new URL(req.url, 'http://stub');
    const body = pathname === '/auth/v1/user' ? user : pathname.startsWith('/rest/v1/listings') ? [LISTING_ROW] : [];
    return res.writeHead(200, headers).end(JSON.stringify(body));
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
      env: { PATH, HOME, NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54399', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder' },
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
  const app = { target };
  const port = await listen(
    http.createServer(async (req, res) => {
      if (network === 'offline') return req.socket.destroy();
      const { pathname } = new URL(req.url, 'http://front');
      if (req.method === 'GET' && pathname.startsWith('/api/')) {
        if (network === 'slow') await sleep(11_500);
        const who = /who=(\w)/.exec(req.headers.cookie ?? '')?.[1];
        return res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'private, no-store' }).end(JSON.stringify(answerFor(pathname, who)));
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
const PAGES = ['/favorites', '/messages', '/settings'];
let browser;

async function device(app) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'allow' });
  await context.addInitScript(() => localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: 'en', appearance: 'light', soundAlerts: false })));
  const signIn = (who) =>
    context.addCookies([
      { name: 'who', value: who, url: app.url },
      { name: 'sb-127-auth-token', value: `base64-${b64(session)}`, url: app.url },
    ]);
  await signIn('A');
  const page = await context.newPage();
  await page.goto(`${app.url}/privacy`);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 20_000 });
  const texts = async () => {
    const seen = {};
    for (const at of PAGES) {
      await page.goto(`${app.url}${at}`).catch(() => {});
      await sleep(2000);
      seen[at] = (await page.locator('body').innerText().catch(() => 'no page')).replace(/\s+/g, ' ').trim();
    }
    return seen;
  };
  /** Each route's answer as the page gets it: the person it belongs to, "public", or "failed". */
  const fetchAll = (list = routes) =>
    page.evaluate(
      async (paths) =>
        Object.fromEntries(
          await Promise.all(
            paths.map(async (p) => [
              p,
              await fetch(p).then((r) => r.text()).then((t) => /person-\w/.exec(t)?.[0] ?? 'public', () => 'failed'),
            ]),
          ),
        ),
      list,
    );
  const stored = () =>
    page.evaluate(async () => {
      const found = {};
      for (const name of await caches.keys()) {
        if (name.includes('precache')) continue;
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          const text = await (await cache.match(request, { ignoreVary: true })).text().catch(() => '');
          (found[name] ??= []).push({ url: request.url.replace(location.origin, ''), person: /person-\w/.exec(text)?.[0] ?? (text.includes('nobody@example.invalid') ? 'email' : null) });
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
            all.onsuccess = () => { open.result.close(); resolve(all.result.map((e) => e.cacheName)); };
          };
        }),
    );
  return { context, page, signIn, texts, fetchAll, stored, recorded };
}

const every = (answers, list, value) => list.every((route) => answers[route] === value);
const result = {};
try {
  const [oldPort, newPort] = await Promise.all([serve(args.old), serve(args.new)]);
  browser = await chromium.launch();
  const apps = { old: await front(oldPort), new: await front(newPort), update: await front(oldPort) };
  const names = Object.keys(apps);
  const devices = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await device(apps[name])])));
  const both = async (run) => Object.fromEntries(await Promise.all(['old', 'new'].map(async (name) => [name, await run(devices[name], name)])));

  // Person A uses the app online. The old rule keeps the last 16 answers.
  const online = await both(async (d) => ({ texts: await d.texts(), answers: await d.fetchAll() }));
  await devices.update.fetchAll();
  await sleep(500);
  const stored = await both((d) => d.stored());
  result.stored = Object.fromEntries(Object.entries(stored).map(([name, found]) => [name, Object.fromEntries(Object.entries(found).map(([cache, list]) => [cache, list.map((e) => `${e.url}${e.person ? ` <${e.person}>` : ''}`)]))]));
  const api = (found) => Object.values(found).flat().filter((e) => e.url.startsWith('/api/')).map((e) => e.url.split('?')[0]).sort();
  check('online, every route answers for person A in both builds', ['old', 'new'].every((n) => every(online[n].answers, personal, 'person-A')), online);
  check('online, the pages show the same in both builds', JSON.stringify(online.old.texts) === JSON.stringify(online.new.texts), { old: online.old.texts, new: online.new.texts });
  check('old build: personal answers are stored (the reported problem)', api(stored.old).some((url) => personal.includes(url)), api(stored.old));
  check('new build: only the public routes are stored', JSON.stringify([...new Set(api(stored.new))]) === JSON.stringify(PUBLIC), api(stored.new));

  // An update on a device that holds old copies.
  const before = { caches: Object.keys(await devices.update.stored()), recorded: (await devices.update.recorded()).filter((c) => c === 'apis').length };
  apps.update.target = newPort;
  await devices.update.page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await sleep(3000);
  const after = { caches: Object.keys(await devices.update.stored()), recorded: (await devices.update.recorded()).filter((c) => c === 'apis').length };
  check('update: the device held old copies and their list', before.caches.includes('apis') && before.recorded > 0, before);
  check('update: both are gone when the new worker takes over, without reopening the app', !after.caches.includes('apis') && after.recorded === 0, after);

  // Offline, person A.
  network = 'offline';
  result.offline = await both((d) => d.texts());
  result.online = online.new.texts;

  // The same device offline, now person B.
  await both((d) => d.signIn('B'));
  const offline = await both((d) => d.fetchAll());
  const leaked = (answers) => personal.filter((route) => answers[route] === 'person-A');
  check('old build, offline: person B gets answers of person A', leaked(offline.old).length > 0, offline.old);
  check('new build, offline: every personal route fails, none is replayed', every(offline.new, personal, 'failed'), offline.new);
  check('new build, offline: the public routes still answer', every(offline.new, PUBLIC, 'public'), offline.new);

  // Slow, person B. In the old build the copy of person A wins after 10 s. Six at a time: the browser opens no more per host.
  network = 'slow';
  const sample = [...PUBLIC.slice(0, 1), ...leaked(offline.old).slice(0, 5)];
  const slow = await both((d) => d.fetchAll(sample));
  check('old build, slow: person B gets answers of person A', leaked(slow.old).length > 0, slow.old);
  check('new build, slow: person B waits and gets their own', every(slow.new, sample.slice(1), 'person-B'), slow.new);
  result.leaked = { offline: leaked(offline.old), slow: leaked(slow.old) };
} finally {
  await browser?.close();
  for (const child of children) child.kill('SIGTERM');
  for (const server of servers) { server.closeAllConnections(); server.close(); }
}
if (args.out) fs.writeFileSync(args.out, JSON.stringify(result, null, 1));
console.log(`${checks - failures} of ${checks} pass`);
process.exitCode = failures ? 1 : 0;
