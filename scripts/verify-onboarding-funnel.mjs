#!/usr/bin/env node
// Usage: node scripts/verify-onboarding-funnel.mjs [--baseline SHA] [--out DIR]
//
// Release gate for the onboarding counters (.planning/quick/261224-onboarding-funnel/PLAN.md, parts B and G4).
// Builds the committed HEAD in throwaway worktrees, runs the real route and the real app in Chromium against a
// throwaway Postgres with every migration behind a local PostgREST, and proves that only a production
// deployment with the flag on writes anything. `--baseline` also compares the flag-off app with an older commit.
//
// Everything is local: the script takes no address, generates its own keys and refuses to run when the
// environment names a Supabase project elsewhere. Needs docker, psql and Playwright.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, promisify } from 'node:util';

const { values: args } = parseArgs({ options: { baseline: { type: 'string' }, out: { type: 'string' } } });
const REPO = path.resolve(import.meta.dirname, '..');
const POSTGREST = 'public.ecr.aws/supabase/postgrest:v13.0.7';
const FUNNEL_PATH = '/api/onboarding/funnel';
const sleep = promisify(setTimeout);

function assertLocal(name, address) {
  let host = '';
  try {
    host = new URL(address).hostname;
  } catch {
    // Not an address: refused below.
  }
  if (host !== '127.0.0.1') {
    console.error(`REFUSED: ${name} is not a 127.0.0.1 address. This check only ever talks to a local database.`);
    process.exit(2);
  }
}
for (const name of ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_URL', 'DATABASE_URL', 'SUPABASE_DB_URL']) {
  if (process.env[name]) assertLocal(name, process.env[name]);
}

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'onboarding-funnel-'));
const out = path.resolve(args.out ?? path.join(work, 'evidence'));
fs.mkdirSync(out, { recursive: true });

let checks = 0;
let failures = 0;
function check(name, ok, detail = '') {
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok || !detail ? '' : `\n     ${detail}`}`);
}
const same = (name, actual, expected) =>
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)}\n     want ${JSON.stringify(expected)}`);

const cleanups = [];
const git = (...a) => execFileSync('git', ['-C', REPO, ...a], { encoding: 'utf8' }).trim();
const freePort = () =>
  new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

function run(command, commandArgs, { log, ...options }) {
  return new Promise((resolve, reject) => {
    const fd = fs.openSync(log, 'w');
    const child = spawn(command, commandArgs, { ...options, stdio: ['ignore', fd, fd] });
    child.on('error', reject);
    child.on('exit', (code) => {
      fs.closeSync(fd);
      if (code === 0) resolve();
      else reject(new Error(`${command} ${commandArgs[0]} exited with ${code}:\n${fs.readFileSync(log, 'utf8').slice(-1500)}`));
    });
  });
}

/** Forwards to `target()` and hands every request to `onRequest`, which may answer it by returning true. */
async function forwarder(target, onRequest, rewrite = (url) => url) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (onRequest(req, body.toString('utf8'), res)) return;
      const upstream = http.request(
        { host: '127.0.0.1', port: target(), method: req.method, path: rewrite(req.url), headers: req.headers },
        (answer) => {
          res.writeHead(answer.statusCode, answer.headers);
          answer.pipe(res);
        },
      );
      upstream.on('error', () => res.headersSent || res.writeHead(502).end());
      upstream.end(body);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => server.closeAllConnections?.() ?? server.close());
  return server.address().port;
}

// --- Database: every migration in a throwaway container, behind PostgREST -----------------------

const dbPort = await freePort();
const restPort = await freePort();
const dbName = `snapit-migration-check-${dbPort}`;
const restName = `snapit-funnel-rest-${restPort}`;
const psql = (sql, user = 'postgres') =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', String(dbPort), '-U', user, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAtX', '-c', sql], {
    encoding: 'utf8',
    // An inherited PGHOSTADDR would win over the 127.0.0.1 above.
    env: { ...process.env, PGPASSWORD: 'postgres', PGHOSTADDR: '127.0.0.1' },
  }).trim();
const rows = () =>
  Object.fromEntries(
    psql(`select mode || ' ' || from_step || '>' || to_step || '=' || runs from public.onboarding_funnel_daily order by mode, from_step, to_step`)
      .split('\n')
      .filter(Boolean)
      .map((line) => [line.slice(0, line.lastIndexOf('=')), Number(line.slice(line.lastIndexOf('=') + 1))]),
  );
const clearRows = () => psql('truncate public.onboarding_funnel_daily');

const jwtSecret = crypto.randomBytes(32).toString('hex');
const b64 = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
function localKey(role) {
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ role, iss: 'local-check', exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${unsigned}.${crypto.createHmac('sha256', jwtSecret).update(unsigned).digest('base64url')}`;
}

let hangDatabase = false;
let rpcCalls = 0;

async function startDatabase() {
  cleanups.push(() => execFileSync('docker', ['rm', '-f', dbName, restName], { stdio: 'ignore' }));
  await run('bash', ['supabase/tests/run-local.sh', String(dbPort)], {
    cwd: REPO,
    env: { ...process.env, KEEP_DB: '1' },
    log: path.join(out, 'migrations.log'),
  });
  psql(`alter role authenticator with login password 'postgres'`, 'supabase_admin');
  execFileSync('docker', [
    'run', '-d', '--name', restName, '--network', 'host',
    '-e', `PGRST_DB_URI=postgres://authenticator:postgres@127.0.0.1:${dbPort}/postgres`,
    '-e', 'PGRST_DB_SCHEMAS=public', '-e', 'PGRST_DB_ANON_ROLE=anon', '-e', `PGRST_JWT_SECRET=${jwtSecret}`,
    '-e', 'PGRST_SERVER_HOST=127.0.0.1', '-e', `PGRST_SERVER_PORT=${restPort}`, POSTGREST,
  ], { stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    const ok = await fetch(`http://127.0.0.1:${restPort}/`).then((r) => r.ok, () => false);
    if (ok) return;
    await sleep(500);
  }
  throw new Error('PostgREST did not start');
}

// --- App: HEAD built per variant in its own worktree --------------------------------------------

const gatewayPort = await forwarder(
  () => restPort,
  (req) => {
    if (!req.url.includes('/rpc/record_onboarding_moves')) return false;
    rpcCalls += 1;
    return hangDatabase;
  },
  (url) => url.replace(/^\/rest\/v1/, ''),
);
const databaseUrl = `http://127.0.0.1:${gatewayPort}`;
assertLocal('the database address', databaseUrl);

// Only what a build needs: no key or project of the surrounding shell reaches the app.
const baseEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => /^(PATH|HOME|LANG|TMPDIR|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|(https?|no)_proxy)$/i.test(name)),
);
const appEnv = (variant) => ({
  ...baseEnv,
  NODE_ENV: 'production',
  NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_SUPABASE_URL: databaseUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: localKey('anon'),
  SUPABASE_SERVICE_ROLE_KEY: localKey('service_role'),
  NEXT_PUBLIC_PAYWALL_ENABLED: variant.paid ? 'true' : '',
  NEXT_PUBLIC_ONBOARDING_ENABLED: variant.paid ? '' : 'true',
  NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED: variant.funnel ? 'true' : '',
});

const head = git('rev-parse', 'HEAD');
const variants = {
  free: { sha: head, funnel: true, paid: false },
  paid: { sha: head, funnel: true, paid: true },
  off: { sha: head, funnel: false, paid: false },
  offPaid: { sha: head, funnel: false, paid: true },
  ...(args.baseline
    ? {
        baseline: { sha: git('rev-parse', args.baseline), funnel: false, paid: false },
        baselinePaid: { sha: git('rev-parse', args.baseline), funnel: false, paid: true },
      }
    : {}),
};

async function build(name, variant) {
  variant.name = name;
  variant.dir = path.join(work, name);
  git('worktree', 'add', '--detach', '--quiet', variant.dir, variant.sha);
  cleanups.push(() => git('worktree', 'remove', '--force', variant.dir));
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(variant.dir, 'node_modules'));
  await run('npm', ['run', 'build'], {
    cwd: variant.dir,
    env: { ...appEnv(variant), VERCEL_ENV: 'production' },
    log: path.join(out, `build-${name}.log`),
  });
  const hosted = fs
    .readdirSync(path.join(variant.dir, '.next'), { recursive: true })
    .filter((file) => /\.(js|html|json|rsc)$/.test(file) && !file.startsWith('cache'))
    .filter((file) => /https:\/\/[a-z0-9]{20}\.supabase\.co/.test(fs.readFileSync(path.join(variant.dir, '.next', file), 'utf8')));
  if (hosted.length > 0) throw new Error(`REFUSED: build ${name} contains a hosted Supabase address (${hosted[0]})`);
}

/** Starts one build with the given VERCEL_ENV behind a forwarder that logs every request the browser makes. */
async function serve(variant, vercelEnv) {
  const port = await freePort();
  const log = path.join(out, `server-${variant.name}-${vercelEnv ?? 'unset'}.log`);
  const fd = fs.openSync(log, 'w');
  const env = appEnv(variant);
  if (vercelEnv) env.VERCEL_ENV = vercelEnv;
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: variant.dir,
    env,
    stdio: ['ignore', fd, fd],
  });
  const stop = () => child.exitCode === null && child.kill('SIGTERM');
  cleanups.push(stop);
  const requests = [];
  const front = await forwarder(
    () => port,
    (req, body) => {
      requests.push({ method: req.method, path: req.url, headers: req.headers, body });
      return false;
    },
  );
  const url = `http://127.0.0.1:${front}`;
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(url).then((r) => r.ok, () => false)) break;
    if (i === 99) throw new Error(`${variant.name} did not start, see ${log}`);
    await sleep(200);
  }
  requests.length = 0;
  return { url, requests, stop, log: () => fs.readFileSync(log, 'utf8'), funnel: () => requests.filter((r) => r.path.startsWith(FUNNEL_PATH)) };
}

const post = (app, body, headers = {}) =>
  fetch(`${app.url}${FUNNEL_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

// --- Browser ------------------------------------------------------------------------------------

let browser;
const external = new Set();

/** `answers` maps a path to the reply the browser gets instead of the server's; null lets the request through. */
async function visitor(app, language, { init, search = '', answers } = {}) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    // A service worker would answer some requests before they can be replaced.
    serviceWorkers: answers ? 'block' : 'allow',
  });
  await context.addCookies([{ name: 'sb-local-auth-token', value: 'must-not-be-sent', url: app.url }]);
  await context.addInitScript((lang) => {
    if (!localStorage.getItem('shoumanwu_app_preferences')) {
      localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: lang, appearance: 'light', soundAlerts: false }));
    }
  }, language);
  if (init) await context.addInitScript(init);
  await context.route(
    (url) => url.hostname !== '127.0.0.1',
    (route) => {
      external.add(new URL(route.request().url()).hostname);
      return route.abort();
    },
  );
  for (const [pathname, answer] of Object.entries(answers ?? {})) {
    await context.route((url) => url.pathname === pathname, (route) => route.fulfill(answer(route.request())));
  }
  const page = await context.newPage();
  await page.goto(`${app.url}/${search}`);
  const overlay = page.getByTestId('onboarding-overlay');
  await overlay.waitFor();
  const screen = () => overlay.getAttribute('data-screen');
  const leaveStep = async (button) => {
    const before = await screen();
    await button.click();
    await page.waitForFunction(
      (old) => document.querySelector('[data-testid="onboarding-overlay"]')?.getAttribute('data-screen') !== old,
      before,
    );
    await sleep(300); // the old step fades out before the new one can be used
  };
  const next = async () => {
    const at = await screen();
    if (at === 'interests' || at === 'mobility') await overlay.getByRole('checkbox').first().click();
    if (at === 'city') await overlay.getByRole('radio').first().click();
    await leaveStep(page.getByTestId(at === 'preview' ? 'preview-save' : 'onboarding-continue'));
  };
  const walkTo = async (target, onStep = async () => {}) => {
    const seen = [await screen()];
    await onStep(seen[0]);
    while (seen.at(-1) !== target) {
      if (seen.length > 15) throw new Error(`never reached ${target}: ${seen}`);
      await next();
      seen.push(await screen());
      await onStep(seen.at(-1));
    }
    return seen;
  };
  return { context, page, overlay, walkTo, leaveStep };
}

const chain = (...steps) => steps.slice(1).map((step, i) => `${steps[i]}>${step}`);
const total = (mode, ...runs) => {
  const sum = {};
  for (const move of runs.flat()) sum[`${mode} ${move}`] = (sum[`${mode} ${move}`] ?? 0) + 1;
  return Object.fromEntries(Object.entries(sum).sort(([a], [b]) => (a < b ? -1 : 1)));
};
const sorted = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Waits for the database to hold the expected totals, then a little longer to catch extra writes. */
async function settledRows(expected) {
  for (let i = 0; i < 40 && JSON.stringify(sorted(rows())) !== JSON.stringify(expected); i += 1) await sleep(200);
  await sleep(500);
  return sorted(rows());
}

const ZH = ['start', 'hook', 'how', 'weekly', 'map', 'favorites', 'contact', 'trust', 'interests', 'mobility', 'city', 'preview', 'account'];
const IT = ZH.filter((step) => step !== 'contact');
const upTo = (steps, last) => chain(...steps.slice(0, steps.indexOf(last) + 1));
const VALID_FREE = { v: 1, mode: 'free', moves: [['start', 'hook'], ['hook', 'how']] };

/** The same visitors on every free build: three tabs closed at different steps, one visitor who finishes. */
async function walkVisitors(app, label) {
  const leave = async (language, step) => {
    const v = await visitor(app, language);
    await v.walkTo(step);
    await v.page.screenshot({ path: path.join(out, `${label}-${language}-${step}.png`) });
    await v.page.close();
    return v.context;
  };
  const finish = async () => {
    const v = await visitor(app, 'it');
    await v.walkTo('account');
    await v.page.getByTestId('account-skip').click();
    await v.overlay.waitFor({ state: 'detached' });
    const stored = await v.page.evaluate(() => Object.keys(localStorage).sort());
    await v.page.close();
    return { context: v.context, stored };
  };
  const [a, b, c, d] = await Promise.all([leave('zh', 'how'), leave('it', 'trust'), leave('zh', 'account'), finish()]);
  return { stored: d.stored, close: () => Promise.all([a, b, c, d.context].map((context) => context.close())) };
}
const VISITOR_ROWS = total('free', upTo(ZH, 'how'), upTo(IT, 'trust'), upTo(ZH, 'account'), [...upTo(IT, 'account'), 'account>finished_guest']);

/** Every pair of names through the route, against what the database function itself accepts. */
async function routeMatchesDatabase(app, mode) {
  const list = psql(`select pg_get_constraintdef(oid) from pg_constraint where conname = 'onboarding_funnel_forward_known_step'`);
  const names = [...new Set([...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])), 'invented'];
  clearRows();
  psql(`do $$ declare a text; b text; names text[] := array['${names.join("','")}']; begin
    foreach a in array names loop foreach b in array names loop
      begin perform public.record_onboarding_moves(1::smallint, '${mode}', jsonb_build_array(jsonb_build_array(a, b)));
      exception when check_violation then null; end;
    end loop; end loop; end $$`);
  const accepted = Object.keys(rows());
  clearRows();
  const pairs = names.flatMap((a) => names.map((b) => [a, b]));
  for (let i = 0; i < pairs.length; i += 20) {
    await Promise.all(pairs.slice(i, i + 20).map((move) => post(app, { v: 1, mode, moves: [move] }).then((r) => r.arrayBuffer())));
  }
  same(`${mode}: the route accepts exactly the ${accepted.length} moves the database accepts, of ${pairs.length}`, Object.keys(rows()), accepted);
}

async function checkFree() {
  clearRows();
  rpcCalls = 0;
  await Promise.all(['preview', undefined].map(async (vercelEnv) => {
    const app = await serve(variants.free, vercelEnv);
    const label = `VERCEL_ENV=${vercelEnv ?? '(unset)'}`;
    same(`${label}: a valid post gets 204`, (await post(app, VALID_FREE)).status, 204);
    const v = await visitor(app, 'zh');
    await v.walkTo('how');
    await v.page.close();
    for (let i = 0; i < 25 && app.funnel().length < 2; i += 1) await sleep(200);
    await v.context.close();
    same(`${label}: the browser did send its counts`, app.funnel().length, 2);
    app.stop();
  }));
  same('VERCEL_ENV=preview and unset: zero rows', rows(), {});
  same('VERCEL_ENV=preview and unset: the database was never called', rpcCalls, 0);

  const app = await serve(variants.free, 'production');
  clearRows();
  await post(app, VALID_FREE);
  same('production: a valid post writes its two rows', rows(), { 'free hook>how': 1, 'free start>hook': 1 });
  for (const [name, body, status, headers] of [
    ['another version', { ...VALID_FREE, v: 2 }, 400],
    ['the other mode', { ...VALID_FREE, mode: 'paid' }, 400],
    ['more than 2 KB', { ...VALID_FREE, pad: 'x'.repeat(2100) }, 413],
    ['another site', VALID_FREE, 403, { 'sec-fetch-site': 'cross-site' }],
  ]) {
    same(`production: refuses ${name}`, (await post(app, body, headers)).status, status);
  }
  same('production: refused posts wrote nothing', rows(), { 'free hook>how': 1, 'free start>hook': 1 });
  await routeMatchesDatabase(app, 'free');

  clearRows();
  app.requests.length = 0;
  const visitors = await walkVisitors(app, 'free');
  same('browser: totals match three closed tabs (zh how, it trust, zh account) and one finished visit', await settledRows(VISITOR_ROWS), VISITOR_ROWS);
  await visitors.close();
  const sent = app.funnel();
  same('browser: one request per visit', sent.length, 4);
  check('browser: no cookie and no referrer on any of them', sent.every((r) => !r.headers.cookie && !r.headers.referer), JSON.stringify(sent.map((r) => r.headers)));
  check('browser: other requests did carry the test cookie', app.requests.some((r) => r.headers.cookie?.includes('must-not-be-sent')));
  check('browser: only version, mode and moves in the body, nothing in the address',
    sent.every((r) => r.path === FUNNEL_PATH && Object.keys(JSON.parse(r.body)).join() === 'v,mode,moves'));

  clearRows();
  app.requests.length = 0;
  const silent = [
    ['switched off by the visitor', { init: () => localStorage.setItem('zerodollar_onboarding_count_off', '1') }],
    ['Global Privacy Control', { init: () => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true }) }],
    ['?onboarding=1', { search: '?onboarding=1' }],
  ];
  await Promise.all(silent.map(async ([, options]) => {
    const v = await visitor(app, 'zh', options);
    await v.walkTo('how');
    await v.page.close();
    await sleep(700);
    await v.context.close();
  }));
  same(`browser: nothing is sent when ${silent.map(([name]) => name).join(', or ')}`, app.funnel().length, 0);
  same('browser: and writes nothing', rows(), {});

  hangDatabase = true;
  const started = Date.now();
  const status = (await post(app, VALID_FREE)).status;
  const took = Date.now() - started;
  hangDatabase = false;
  check(`production: a silent database still gets 204 after about 2 s (${status}, ${took} ms)`, status === 204 && took > 1500 && took < 4000);
  const lines = app.log().split('\n').filter((line) => line.includes('[onboarding/funnel]'));
  check('production: that is one log line, without the body', lines.length === 1 && !/hook|start|moves/.test(lines[0]), lines.join('\n'));
  app.stop();
  return visitors.stored;
}

async function checkPaid() {
  const app = await serve(variants.paid, 'production');
  await routeMatchesDatabase(app, 'paid');
  clearRows();
  const v = await visitor(app, 'en');
  await v.leaveStep(v.overlay.getByRole('button', { name: 'Skip' }));
  await v.leaveStep(v.page.getByTestId('preview-see-plans'));
  await v.page.screenshot({ path: path.join(out, 'paid-en-paywall.png') });
  await v.page.getByTestId('paywall-close').click();
  await v.overlay.waitFor({ state: 'detached' });
  const expected = total('paid', chain('start', 'hook', 'preview', 'paywall', 'paywall_closed'));
  same('browser: closing the paywall counts as leaving there', await settledRows(expected), expected);
  await v.context.close();
  clearRows();
  await backFromStripe(app);
  const once = total('paid', chain('start', 'hook', 'preview', 'paywall', 'checkout'));
  same('browser: Back from Stripe and closing the paywall adds no second end', await settledRows(once), once);
  app.stop();
}

/** Reaches the paywall, returns to it as after Google sign-in, goes to a stand-in for Stripe, presses Back and closes.
 * Pages are sent with `no-store`, so Chromium loads them again instead of restoring them; the component tests
 * cover a browser that does restore them. */
async function backFromStripe(app) {
  const stripe = 'https://checkout.stripe.test/pay';
  const v = await visitor(app, 'en', {
    answers: {
      '/api/stripe/checkout': () => ({ json: { url: stripe } }),
      '/pay': () => ({ contentType: 'text/html', body: '<title>stand-in</title>' }),
    },
  });
  await v.leaveStep(v.overlay.getByRole('button', { name: 'Skip' }));
  await v.leaveStep(v.page.getByTestId('preview-see-plans'));
  await v.page.goto(`${app.url}/?onboarding=resume`);
  await v.page.getByTestId('paywall-cta').click();
  await v.page.waitForURL(stripe);
  await v.page.goBack({ waitUntil: 'commit' });
  await v.page.getByTestId('paywall-close').waitFor();
  const type = await v.page.evaluate(() => performance.getEntriesByType('navigation')[0].type);
  same('browser: Back from Stripe loads the page again', type, 'back_forward');
  await v.page.getByTestId('paywall-close').click();
  await v.overlay.waitFor({ state: 'detached' });
  await v.page.close();
  await sleep(700);
  await v.context.close();
}

/**
 * Method, address with query, body and the headers that matter. File hashes and chunk numbers are removed. Next's
 * own link prefetches are only counted: one build differs from itself in which link it prefetches a second time.
 */
function describeRequest(r) {
  const address = r.path.includes('_rsc=')
    ? '(link prefetch)'
    : r.path
        .replace(/([-.])[0-9a-f]{16,20}(?=[-.])/g, '$1HASH')
        .replace(/chunks\/\d+(?=[-.]HASH)/, 'chunks/N')
        .replace(/_next\/static\/[\w-]{21}\//, '_next/static/BUILD/');
  const referer = (r.headers.referer ?? '').replace(/^http:\/\/[^/]+/, '');
  return [r.method, address, `type=${r.headers['content-type'] ?? ''}`, `cookie=${Boolean(r.headers.cookie)}`, `referer=${referer}`, r.body].join(' ');
}
/** Generated ids count renders before this one, so they differ between two loads of the same build. */
const pageOf = async (v) => (await v.overlay.evaluate((el) => el.outerHTML)).replace(/radix-_r_\w+_/g, 'radix-id');

/** One slow visitor on the paid flow: paywall, sign-in notice, emailed link, close. */
async function observePaid(variant) {
  const app = await serve(variant, 'production');
  const steps = {};
  let link = null;
  const v = await visitor(app, 'zh', {
    answers: {
      '/api/stripe/checkout': (request) => {
        steps['checkout request'] = `${request.method()} ${request.postData()}`;
        return { status: 401, json: { error: 'sign_in_required' } };
      },
      '/auth/v1/otp': (request) => {
        if (request.method() === 'POST') link = new URL(request.url()).searchParams.get('redirect_to').replace(app.url, '');
        return { json: {}, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } };
      },
    },
  });
  await v.page.waitForLoadState('networkidle');
  await v.walkTo('preview', async (step) => void (steps[step] = await pageOf(v)));
  await v.leaveStep(v.page.getByTestId('preview-see-plans'));
  await v.page.waitForLoadState('networkidle');
  steps.paywall = await pageOf(v);
  await v.page.getByTestId('paywall-cta').click();
  await v.page.getByTestId('paywall-sign-in').waitFor();
  steps['sign-in notice'] = await pageOf(v);
  await v.page.getByTestId('paywall-email-email').fill('nobody@example.invalid');
  await v.page.getByTestId('paywall-email-send').click();
  await v.page.getByTestId('paywall-email-sent').waitFor();
  steps['emailed link'] = link;
  await v.page.getByTestId('paywall-close').click();
  await v.overlay.waitFor({ state: 'detached' });
  await v.page.waitForLoadState('networkidle');
  steps['address after closing'] = new URL(v.page.url()).pathname + new URL(v.page.url()).search;
  const stored = await v.page.evaluate(() => Object.keys(localStorage).sort());
  await v.page.close();
  await v.context.close();
  app.stop();
  return { steps, stored, requests: app.requests.map(describeRequest).sort(), funnel: app.funnel().length };
}

/** What a visitor and the network see on a flag-off build. */
async function observe(variant) {
  const app = await serve(variant, 'production');
  const steps = {};
  const v = await visitor(app, 'zh');
  await v.page.waitForLoadState('networkidle');
  // From here on the service worker answers for files it has stored; before, it would depend on timing.
  await v.page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await v.walkTo('account', async (step) => void (steps[step] = await pageOf(v)));
  await v.page.getByTestId('account-skip').click();
  await v.overlay.waitFor({ state: 'detached' });
  await v.page.waitForLoadState('networkidle');
  await v.page.close();
  await v.context.close();
  const requests = app.requests.map(describeRequest).sort();
  const visitors = await walkVisitors(app, variant.name);
  await sleep(1000);
  await visitors.close();
  const seen = { steps, requests, stored: visitors.stored, funnel: app.funnel().length };
  return { app, seen };
}

async function checkOff(storedWithFunnel) {
  clearRows();
  rpcCalls = 0;
  // The baseline has no counting route, so all can be watched at the same time.
  const [{ app, seen }, paid, before, paidBefore] = await Promise.all([
    observe(variants.off),
    observePaid(variants.offPaid),
    variants.baseline && observe(variants.baseline),
    variants.baselinePaid && observePaid(variants.baselinePaid),
  ]);
  same('flag off: five free visits and a paid one send no counting request', seen.funnel + paid.funnel, 0);
  same('flag off: a hand-made post gets 204', (await post(app, VALID_FREE)).status, 204);
  same('flag off: zero rows', rows(), {});
  same('flag off: the database was never called', rpcCalls, 0);
  same('flag on leaves the same keys in browser storage as flag off', storedWithFunnel, seen.stored);
  app.stop();
  if (!before) {
    console.log('note: no --baseline, so "flag off behaves as before" was NOT compared');
    return;
  }
  before.app.stop();
  compare('free', seen, before.seen);
  compare('paid', paid, paidBefore);
}

function compare(mode, now, before) {
  const count = (list) => list.reduce((sum, r) => sum.set(r, (sum.get(r) ?? 0) + 1), new Map());
  for (const [what, keep] of [
    ['app requests (method, address, query, body, count; link prefetches by number only)', (r) => !r.includes('/_next/')],
    // The service worker stores every build file, so the new route's own file is the one expected addition.
    ["build file requests (names without hashes, count; apart from the new routes' own files)",
      (r) => r.includes('/_next/') && !/app\/api\/(onboarding\/funnel|user\/marketing-consent)\/route-HASH\.js/.test(r)],
  ]) {
    const [a, b] = [count(now.requests.filter(keep)), count(before.requests.filter(keep))];
    const different = [...new Set([...a.keys(), ...b.keys()])].filter((r) => a.get(r) !== b.get(r));
    check(`flag off, ${mode}: same ${[...a.values()].reduce((x, y) => x + y, 0)} ${what} as the baseline`, different.length === 0,
      different.map((r) => `now ${a.get(r) ?? 0}, baseline ${b.get(r) ?? 0}: ${r}`).join('\n     '));
  }
  same(`flag off, ${mode}: same browser storage as the baseline`, now.stored, before.stored);
  same(`flag off, ${mode}: same steps as the baseline`, Object.keys(now.steps), Object.keys(before.steps));
  const different = Object.keys(now.steps).filter((step) => now.steps[step] !== before.steps[step]);
  const firstDifference = (step) => {
    const [a, b] = [now.steps[step] ?? '', before.steps[step] ?? ''];
    let i = 0;
    while (i < a.length && a[i] === b[i]) i += 1;
    return `${step}: ...${a.slice(Math.max(0, i - 80), i + 160)}\n     baseline: ...${b.slice(Math.max(0, i - 80), i + 160)}`;
  };
  check(`flag off, ${mode}: identical: ${Object.keys(now.steps).join(', ')}`, different.length === 0, different.map(firstDifference).join('\n     '));
}

try {
  console.log(`commit ${head}${args.baseline ? `, baseline ${variants.baseline.sha}` : ''}`);
  if (git('status', '--porcelain')) console.log('note: uncommitted changes are NOT part of this check');
  // Three builds at a time: more would only compete for the processor and memory.
  const queue = Object.entries(variants);
  const builder = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await build(...job);
  };
  await Promise.all([startDatabase(), builder(), builder(), builder()]);
  console.log(`built and started after ${Math.round(performance.now() / 1000)} s`);
  browser = await chromium.launch();
  cleanups.push(() => browser.close());
  const stored = await checkFree();
  await checkPaid();
  await checkOff(stored);
  console.log(`blocked outside addresses: ${[...external].sort().join(', ') || 'none'}`);
} catch (error) {
  failures += 1;
  console.error(error);
} finally {
  for (const cleanup of cleanups.reverse()) {
    try {
      await cleanup();
    } catch (error) {
      console.error('cleanup:', error.message);
    }
  }
}
console.log(`RESULT onboarding-funnel: ${checks - failures}/${checks}, evidence in ${out}`);
process.exit(failures === 0 ? 0 : 1);
