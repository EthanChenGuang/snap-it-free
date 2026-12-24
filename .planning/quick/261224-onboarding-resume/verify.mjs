// Usage: node verify.mjs --free DIR --paid DIR [--repro]
//
// Drives two production builds (free and paid onboarding, funnel flag on, VERCEL_ENV=production) in Chromium.
// Sign-in, email and the database are one local stand-in on 127.0.0.1:54399, which the builds must point at
// (NEXT_PUBLIC_SUPABASE_URL). `--repro` runs only the two reported cases, to show them on a build without the fix.
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: { free: { type: 'string' }, paid: { type: 'string' }, repro: { type: 'boolean' } } });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const STUB_PORT = 54399;
const PORTS = { free: 3411, paid: 3412 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let checks = 0;
let failures = 0;
function same(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  checks += 1;
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n     got  ${JSON.stringify(actual)}\n     want ${JSON.stringify(expected)}`}`);
}

// --- Stand-in for Supabase ------------------------------------------------------------------------
const counted = { free: [], paid: [] };
const mailed = {};
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'nobody@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
/** Signed in with the code `payer`: subscribes once the stubbed checkout has been used. */
const PAYER = '00000000-0000-4000-8000-000000000002';
let payerPaid = false;
const session = (id = user.id) => {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, exp, role: 'authenticated', session_id: 's' })}.c2ln`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r', user: { ...user, id } };
};
const stub = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://stub');
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    const json = (value, status = 200) => res.writeHead(status, { ...headers, 'content-type': 'application/json' }).end(JSON.stringify(value));
    if (req.method === 'OPTIONS') return res.writeHead(204, headers).end();
    if (url.pathname.endsWith('/rpc/record_onboarding_moves')) {
      const sent = Object.values(JSON.parse(body));
      counted[sent.includes('paid') ? 'paid' : 'free'].push(...sent.find(Array.isArray).map((move) => move.join('>')));
      return json(null);
    }
    if (url.pathname === '/auth/v1/authorize') {
      const back = new URL(url.searchParams.get('redirect_to'));
      back.searchParams.set('code', 'google');
      return res.writeHead(302, { location: back.href }).end();
    }
    if (url.pathname === '/auth/v1/otp') {
      const back = new URL(url.searchParams.get('redirect_to'));
      mailed[JSON.parse(body).email] = back;
      return json({});
    }
    if (url.pathname === '/auth/v1/token' || url.pathname === '/auth/v1/verify') return json(session(body.includes('"payer"') ? PAYER : user.id));
    if (url.pathname === '/auth/v1/user') {
      const claims = req.headers.authorization?.split('.')[1];
      return claims ? json({ ...user, id: JSON.parse(Buffer.from(claims, 'base64url')).sub }) : json({ code: 401 }, 401);
    }
    if (url.pathname === '/rest/v1/subscriptions' && payerPaid && url.searchParams.get('user_id') === `eq.${PAYER}`) {
      return json([{ user_id: PAYER, status: 'active', current_period_end: null }]);
    }
    if (url.pathname === '/auth/v1/logout') return res.writeHead(204, headers).end();
    if (url.pathname.startsWith('/rest/v1/')) return json(req.headers.accept?.includes('vnd.pgrst.object') ? null : []);
    return json({}, 404);
  });
});
await new Promise((resolve) => stub.listen(STUB_PORT, '127.0.0.1', resolve));

const servers = [];
async function serve(mode) {
  const { PATH, HOME } = process.env;
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORTS[mode])], {
    cwd: path.resolve(args[mode]),
    env: {
      PATH, HOME, NODE_ENV: 'production', VERCEL_ENV: 'production', NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED: 'true',
      NEXT_PUBLIC_ONBOARDING_ENABLED: mode === 'free' ? 'true' : '', NEXT_PUBLIC_PAYWALL_ENABLED: mode === 'paid' ? 'true' : '',
      NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${STUB_PORT}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder', SUPABASE_SERVICE_ROLE_KEY: 'placeholder',
    },
    stdio: ['ignore', 'ignore', process.env.DEBUG ? 'inherit' : 'ignore'],
  });
  servers.push(child);
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(`http://localhost:${PORTS[mode]}/`).then((r) => r.ok, () => false)) return;
    await sleep(200);
  }
  throw new Error(`${mode} did not start`);
}

// --- Browser --------------------------------------------------------------------------------------
const RESUME = 'shoumanwu_onboarding_resume';
const SAVED_ANSWERS = { city: 'padova', categories: ['libri-riviste'], radiusKm: 5 };
let browser;
let visitors = 0;

/** Only `quiet` visitors, who have switched counting off, may run next to others: counts carry nothing that tells visitors apart. */
async function visitor(mode, { init, quiet = false } = {}) {
  if (!quiet) counted[mode].length = 0;
  const address = `visitor-${(visitors += 1)}@example.invalid`;
  const base = `http://localhost:${PORTS[mode]}`;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  context.setDefaultTimeout(10_000);
  await context.addInitScript(() => {
    if (!localStorage.getItem('shoumanwu_app_preferences')) {
      localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: 'en', appearance: 'light', soundAlerts: false }));
    }
  });
  if (quiet) await context.addInitScript(() => localStorage.setItem('zerodollar_onboarding_count_off', '1'));
  if (init) await context.addInitScript(init);
  await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname), (route) => route.abort());
  const errors = [];
  const tab = async (url = `${base}/`) => {
    const page = await context.newPage();
    // The app's service worker registration fails because Playwright blocks it here; everything else counts.
    page.on('pageerror', (error) => /reading 'waiting'/.test(error.message) || errors.push(error.message));
    await page.goto(url);
    const overlay = page.getByTestId('onboarding-overlay');
    const screen = () => overlay.getAttribute('data-screen', { timeout: 10_000 });
    const until = (step) => page.waitForFunction((s) => document.querySelector('[data-testid="onboarding-overlay"]')?.getAttribute('data-screen') === s, step, { timeout: 10_000 }).then(() => sleep(250));
    const press = async (locator) => {
      const before = await screen();
      await locator.click();
      await page.waitForFunction((old) => document.querySelector('[data-testid="onboarding-overlay"]')?.getAttribute('data-screen') !== old, before, { timeout: 10_000 });
      await sleep(250);
    };
    const next = async (answers = {}) => {
      const at = await screen();
      if (at === 'interests') await overlay.getByRole('checkbox', { name: /book/i }).click();
      if (at === 'mobility') await overlay.getByRole('checkbox').nth(1).click();
      if (at === 'city') await overlay.getByRole('radio', { name: answers.city ?? /Padua|Padova/ }).click();
      await press(page.getByTestId(at === 'preview' ? 'preview-save' : at === 'account' ? 'account-continue' : 'onboarding-continue'));
    };
    const walkTo = async (target) => {
      for (let i = 0; i < 16 && (await screen()) !== target; i += 1) await next();
    };
    const settled = async () => {
      // The first step paints before the saved one is applied.
      await overlay.waitFor();
      await sleep(400);
      return screen();
    };
    const reload = async () => {
      await page.reload();
      return settled();
    };
    const email = async (prefix) => {
      await page.getByTestId(`${prefix}-email`).fill(address);
      await page.getByTestId(`${prefix}-send`).click();
      await page.getByTestId(`${prefix}-sent`).waitFor();
      const link = new URL(mailed[address]);
      link.searchParams.set('code', 'mail');
      return link.href;
    };
    const google = async (testId) => {
      await page.getByTestId(testId).click();
      await page.waitForURL(/onboarding=resume/);
      return settled();
    };
    const notNow = async () => {
      await overlay.getByRole('button', { name: 'Not now' }).click();
      await overlay.waitFor({ state: 'detached' });
    };
    /** What a visitor who must see the feed sees: is the flow open, and the address. */
    const uncovered = async () => {
      await sleep(1500);
      const { pathname, search } = new URL(page.url());
      return [await overlay.count(), pathname + search];
    };
    return { page, uncovered, overlay, screen, until, press, next, walkTo, settled, reload, email, google, notNow };
  };
  const stored = async (page) => page.evaluate((prefix) => [localStorage, sessionStorage].flatMap((s) => Object.keys(s)).filter((key) => key.startsWith(prefix)), RESUME);
  const filters = async (page) => {
    const prefs = await page.evaluate(() => JSON.parse(localStorage.getItem('shoumanwu_filter_prefs')));
    return prefs && { city: prefs.city, categories: prefs.categories, radiusKm: prefs.radiusKm };
  };
  /** Closes every tab, so that unsent counts are sent. */
  const counts = async () => {
    for (const page of context.pages()) await page.close({ runBeforeUnload: false });
    await sleep(700);
    await context.close();
    return counted[mode].slice().sort();
  };
  return { context, base, tab, stored, filters, counts, errors };
}

const INTRO = ['start', 'hook', 'how', 'weekly', 'map', 'favorites', 'contact', 'trust', 'interests', 'mobility', 'city', 'preview', 'account'];
const chain = (...steps) => steps.slice(1).map((step, i) => `${steps[i]}>${step}`).sort();

const free = {
  async 'emailed link in a new tab'(t) {
    const v = await visitor('free');
    const a = await v.tab();
    await a.walkTo('account');
    const b = await v.tab(await a.email('account-email'));
    same(`${t}: opens on the account step`, await b.settled(), 'account');
    if (args.repro) return v.context.close();
    await b.page.getByTestId('account-continue').waitFor();
    await b.next();
    await b.notNow();
    same(`${t}: the answers reach the feed filter`, await v.filters(b.page), SAVED_ANSWERS);
    same(`${t}: nothing is left`, await v.stored(b.page), []);
    same(`${t}: every step counted once`, await v.counts(), chain(...INTRO, 'alerts', 'finished'));
  },
  async 'reload after Google'(t) {
    const v = await visitor('free');
    const a = await v.tab();
    await a.walkTo('account');
    same(`${t}: Google returns to the account step`, await a.google('account-google'), 'account');
    same(`${t}: still there after a reload`, await a.reload(), 'account');
    if (args.repro) return v.context.close();
    same(`${t}: and after a second one`, await a.reload(), 'account');
    await a.next();
    same(`${t}: a reload on alerts stays on alerts`, await a.reload(), 'alerts');
    await a.notNow();
    same(`${t}: the answers reach the feed filter`, await v.filters(a.page), SAVED_ANSWERS);
    same(`${t}: nothing is left`, await v.stored(a.page), []);
    same(`${t}: every step counted once`, await v.counts(), chain(...INTRO, 'alerts', 'finished'));
  },
  async 'normal finish and skips'(t) {
    const v = await visitor('free');
    const a = await v.tab();
    await a.walkTo('account');
    same(`${t}: nothing is stored before leaving to sign in`, await v.stored(a.page), []);
    await a.notNow();
    same(`${t}: "Not now" applies the answers`, [await v.filters(a.page), await v.stored(a.page)], [SAVED_ANSWERS, []]);
    same(`${t}: counted once`, await v.counts(), chain(...INTRO, 'finished_guest'));
    const w = await visitor('free');
    const c = await w.tab();
    await c.press(c.overlay.getByRole('button', { name: 'Skip' }));
    await c.next();
    await c.email('account-email');
    same(`${t}: saved after asking for the email`, (await w.stored(c.page)).length, 1);
    await c.notNow();
    same(`${t}: "Not now" after that leaves nothing`, await w.stored(c.page), []);
    same(`${t}: skip counted once`, await w.counts(), chain('start', 'hook', 'preview', 'account', 'finished_guest'));
  },
  async 'Back and a changed answer'(t) {
    const v = await visitor('free');
    const a = await v.tab();
    await a.walkTo('account');
    await a.google('account-google');
    const back = () => a.press(a.page.getByRole('button', { name: 'Back', exact: true }));
    await a.next();
    await back();
    await back();
    await back();
    await a.next({ city: /Verona/ });
    await a.next();
    same(`${t}: a reload continues at the furthest step`, await a.reload(), 'alerts');
    await a.notNow();
    same(`${t}: with the new answer`, (await v.filters(a.page)).city, 'verona');
    same(`${t}: every step counted once`, await v.counts(), chain(...INTRO, 'alerts', 'finished'));
  },
  async 'code at the plain address, then reload'(t) {
    const v = await visitor('free');
    const a = await v.tab();
    await a.walkTo('account');
    await a.email('account-email');
    await a.page.getByTestId('account-email-code').fill('123456');
    await a.page.getByTestId('account-email-verify').click();
    await a.page.getByTestId('account-continue').waitFor();
    same(`${t}: a signed-in reload stays on the account step`, await a.reload(), 'account');
    await a.next();
    same(`${t}: and on alerts`, await a.reload(), 'alerts');
    await a.notNow();
    same(`${t}: answers applied, nothing left`, [await v.filters(a.page), await v.stored(a.page)], [SAVED_ANSWERS, []]);
    await a.page.reload();
    await sleep(1500);
    same(`${t}: a finished visitor is not sent back in`, await a.overlay.count(), 0);
    same(`${t}: every step counted once`, await v.counts(), chain(...INTRO, 'alerts', 'finished'));
  },
  async 'both tabs reloaded'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    const b = await v.tab(await a.email('account-email'));
    await b.settled();
    await b.page.getByTestId('account-continue').waitFor();
    same(`${t}: first tab, then the emailed one`, [await a.reload(), await b.reload()], ['account', 'account']);
    await b.next();
    await b.notNow();
    await a.page.reload();
    await sleep(1500);
    same(`${t}: once one has finished, the other shows the feed`, [await a.overlay.count(), await v.stored(a.page)], [0, []]);
    await a.page.evaluate(() => {
      localStorage.removeItem('shoumanwu_onboarding_completed_v2');
      localStorage.removeItem('shoumanwu_filter_prefs');
    });
    await a.page.reload();
    await sleep(1500);
    same(`${t}: a signed-in visitor without a copy sees the feed`, await a.overlay.count(), 0);
    await v.context.close();
  },
  async 'changed answer, reload before the account step'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    await a.google('account-google');
    await a.next();
    for (let i = 0; i < 3; i += 1) await a.press(a.page.getByRole('button', { name: 'Back', exact: true }));
    await a.next({ city: /Verona/ });
    same(`${t}: continues on alerts`, await a.reload(), 'alerts');
    await a.notNow();
    same(`${t}: with the new answer`, (await v.filters(a.page)).city, 'verona');
    await v.context.close();
  },
  async 'expiry'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    await a.google('account-google');
    await a.page.evaluate((prefix) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith(prefix));
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), savedAt: Date.now() - 61 * 60_000 }));
    }, RESUME);
    same(`${t}: after 61 minutes the flow restarts`, await a.reload(), 'hook');
    same(`${t}: and the old answers are gone`, await v.stored(a.page), []);
    await v.context.close();
  },
  async 'two tabs'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    const b = await v.tab(await a.email('account-email'));
    await b.settled();
    await b.page.getByTestId('account-continue').waitFor();
    await b.next();
    await b.notNow();
    await a.page.getByTestId('account-continue').waitFor();
    await a.next();
    same(`${t}: the first tab goes on without saving again`, [await a.screen(), await v.stored(a.page)], ['alerts', []]);
    await a.notNow();
    same(`${t}: nothing is left, same answers`, [await v.stored(a.page), await v.filters(a.page)], [[], SAVED_ANSWERS]);
    await v.context.close();
  },
  async 'link opened after the flow ended'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    const link = await a.email('account-email');
    await a.notNow();
    const b = await v.tab(link);
    same(`${t}: the feed, with a plain address`, await b.uncovered(), [0, '/']);
    same(`${t}: signed in, filters kept`, [(await v.context.cookies()).some((c) => c.name.includes('auth-token')), await v.filters(b.page)], [true, SAVED_ANSWERS]);
    await b.page.reload();
    same(`${t}: also after a reload`, await b.uncovered(), [0, '/']);
    await b.page.goto(`${v.base}/?onboarding=1`);
    same(`${t}: ?onboarding=1 still forces it`, await b.settled(), 'hook');
    same(`${t}: no errors`, v.errors, []);
    await v.context.close();
  },
  async 'finished in the other tab'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    const b = await v.tab(await a.email('account-email'));
    await b.settled();
    await a.page.getByTestId('account-continue').waitFor();
    await a.next();
    await a.notNow();
    await b.page.reload();
    same(`${t}: reloading the resume address shows the feed`, await b.uncovered(), [0, '/']);
    await v.context.close();
  },
  async 'link opened by an unfinished visitor'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    const link = await a.email('account-email');
    const other = await visitor('free', { quiet: true });
    same(`${t}: another browser gets the flow`, await (await other.tab(link)).settled(), 'hook');
    await other.context.close();
    await a.page.evaluate((prefix) => {
      const key = Object.keys(localStorage).find((k) => k.startsWith(prefix));
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), savedAt: Date.now() - 61 * 60_000 }));
    }, RESUME);
    same(`${t}: so does an expired copy`, await (await v.tab(link)).settled(), 'hook');
    await v.context.close();
  },
  async 'sign-out'(t) {
    const v = await visitor('free', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    await a.google('account-google');
    same(`${t}: saved while signed in`, (await v.stored(a.page)).length, 1);
    const b = await v.tab(`${v.base}/settings`);
    await b.page.getByRole('button', { name: /sign out|log out/i }).first().click();
    await b.page.waitForFunction((prefix) => !Object.keys(localStorage).some((k) => k.startsWith(prefix)), RESUME, { timeout: 8000 }).catch(() => {});
    same(`${t}: signing out in Settings leaves nothing`, await v.stored(b.page), []);
    await v.context.close();
    const w = await visitor('free', { quiet: true });
    const c = await w.tab();
    await c.walkTo('account');
    await c.google('account-google');
    await c.page.getByTestId('account-switch').click();
    await c.page.getByTestId('account-google').waitFor();
    await sleep(300);
    same(`${t}: "use another account" leaves nothing`, await w.stored(c.page), []);
    same(`${t}: the next sign-in still keeps the place`, await c.google('account-google'), 'account');
    same(`${t}: also after a reload`, await c.reload(), 'account');
    await w.context.close();
  },
  async 'storage refuses the answers'(t) {
    const v = await visitor('free', {
      quiet: true,
      init: () => {
        const { setItem } = Storage.prototype;
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith('shoumanwu_onboarding_resume')) throw new DOMException('full', 'QuotaExceededError');
          return setItem.call(this, key, value);
        };
      },
    });
    const a = await v.tab();
    await a.walkTo('account');
    same(`${t}: back from Google the flow restarts`, await a.google('account-google'), 'hook');
    await a.walkTo('alerts');
    await a.notNow();
    same(`${t}: and can be finished without errors`, [await v.filters(a.page), v.errors], [SAVED_ANSWERS, []]);
    await v.context.close();
  },
};

const signInAtPaywall = async (v, a) => {
  await v.context.route('**/api/stripe/checkout', (route) => route.fulfill({ status: 401, json: { error: 'sign_in_required' } }));
  await a.page.getByTestId('paywall-cta').click();
  await a.page.getByTestId('paywall-sign-in').waitFor();
};
const toPaywall = async (a) => {
  await a.walkTo('preview');
  await a.press(a.page.getByTestId('preview-see-plans'));
};
const TO_PAYWALL = [...INTRO.slice(0, -1), 'paywall'];

const paid = {
  async 'emailed link in a new tab, account step'(t) {
    const v = await visitor('paid');
    const a = await v.tab();
    await a.walkTo('account');
    const b = await v.tab(await a.email('account-email'));
    same(`${t}: opens on the account step`, await b.settled(), 'account');
    if (args.repro) return v.context.close();
    await b.page.getByTestId('account-continue').waitFor();
    await b.next();
    await b.press(b.overlay.getByRole('button', { name: 'Not now' }));
    await b.page.getByTestId('paywall-close').click();
    await b.overlay.waitFor({ state: 'detached' });
    same(`${t}: answers applied, nothing left`, [await v.filters(b.page), await v.stored(b.page)], [SAVED_ANSWERS, []]);
    same(`${t}: every step counted once`, await v.counts(), chain(...INTRO, 'alerts', 'paywall', 'paywall_closed'));
  },
  async 'reload after Google, account step'(t) {
    const v = await visitor('paid');
    const a = await v.tab();
    await a.walkTo('account');
    await a.google('account-google');
    same(`${t}: still there after a reload`, await a.reload(), 'account');
    if (args.repro) return v.context.close();
    await a.next();
    await a.press(a.overlay.getByRole('button', { name: 'Not now' }));
    same(`${t}: a reload on the paywall stays there`, await a.reload(), 'paywall');
    await a.page.getByTestId('paywall-close').click();
    await a.overlay.waitFor({ state: 'detached' });
    same(`${t}: answers applied, nothing left`, [await v.filters(a.page), await v.stored(a.page)], [SAVED_ANSWERS, []]);
    // As before the fix, a reload on the paywall ends the count: it cannot be told from Back from Stripe.
    same(`${t}: no step counted twice`, await v.counts(), chain(...INTRO, 'alerts', 'paywall'));
  },
  async 'emailed link in a new tab, paywall'(t) {
    const v = await visitor('paid');
    const a = await v.tab();
    await toPaywall(a);
    await signInAtPaywall(v, a);
    const b = await v.tab(await a.email('paywall-email'));
    same(`${t}: opens on the paywall`, await b.settled(), 'paywall');
    if (args.repro) return v.context.close();
    await b.page.getByTestId('paywall-close').click();
    await b.overlay.waitFor({ state: 'detached' });
    same(`${t}: answers applied, nothing left`, [await v.filters(b.page), await v.stored(b.page)], [SAVED_ANSWERS, []]);
    same(`${t}: every step counted once`, await v.counts(), chain(...TO_PAYWALL, 'paywall_closed'));
  },
  async 'link opened after closing the paywall'(t) {
    const v = await visitor('paid', { quiet: true });
    const a = await v.tab();
    await toPaywall(a);
    await signInAtPaywall(v, a);
    const link = await a.email('paywall-email');
    await a.page.getByTestId('paywall-close').click();
    await a.overlay.waitFor({ state: 'detached' });
    const b = await v.tab(link);
    same(`${t}: the locked feed, with a plain address`, [await b.uncovered(), await b.page.getByTestId('locked-feed').count()], [[0, '/'], 1]);
    await v.context.close();
  },
  async 'back from Stripe'(t) {
    // Not active yet, then active. `pending` goes through the real return route, which has no Stripe keys here.
    for (const [state, back] of [['pending', '/api/stripe/checkout/return?session_id=cs_test'], ['success', '/?checkout=success']]) {
      payerPaid = false;
      const v = await visitor('paid');
      const a = await v.tab();
      await a.walkTo('account');
      const link = new URL(await a.email('account-email'));
      link.searchParams.set('code', 'payer');
      const b = await v.tab(link.href);
      await b.settled();
      await b.page.getByTestId('account-continue').waitFor();
      await b.next();
      await b.press(b.overlay.getByRole('button', { name: 'Not now' }));
      await v.context.route('**/api/stripe/checkout', (route) => {
        payerPaid = state === 'success';
        return route.fulfill({ json: { url: 'https://checkout.stripe.com/test' } });
      });
      await v.context.route('https://checkout.stripe.com/test', (route) => route.fulfill({ contentType: 'text/html', body: `<script>location.replace('${v.base}${back}')</script>` }));
      const returned = b.page.waitForResponse((r) => r.url().endsWith(`/?checkout=${state}`));
      await b.page.getByTestId('paywall-cta').click();
      await returned;
      same(`${t}, ${state}: nothing covers the feed`, await b.uncovered(), [0, '/']);
      same(`${t}, ${state}: ${state === 'success' ? 'open' : 'locked, with the notice'}`, [await b.page.getByTestId('locked-feed').count(), await b.page.getByTestId('checkout-pending').count()], state === 'success' ? [0, 0] : [1, 1]);
      same(`${t}, ${state}: answers applied, nothing left`, [await v.filters(b.page), await v.stored(b.page)], [SAVED_ANSWERS, []]);
      await b.page.reload();
      same(`${t}, ${state}: also after a reload`, await b.uncovered(), [0, '/']);
      same(`${t}, ${state}: every step counted once`, await v.counts(), chain(...INTRO, 'alerts', 'paywall', 'checkout'));
    }
  },
  async 'checkout return after someone else left the paywall'(t) {
    const v = await visitor('paid', { quiet: true });
    const a = await v.tab();
    await toPaywall(a);
    same(`${t}: the paywall itself writes the filters`, await v.filters(a.page), SAVED_ANSWERS);
    await a.page.evaluate(() => {
      localStorage.setItem('shoumanwu_filter_prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('shoumanwu_filter_prefs')), city: 'verona', categories: [] }));
    });
    await a.page.goto(`${v.base}/?checkout=success`);
    await a.page.waitForFunction((prefix) => !Object.keys(localStorage).some((k) => k.startsWith(prefix)), RESUME);
    same(`${t}: the return keeps the next person's filters`, await v.filters(a.page), { ...SAVED_ANSWERS, city: 'verona', categories: [] });
    await v.context.close();
  },
  async 'another account on the paywall'(t) {
    const v = await visitor('paid', { quiet: true });
    const a = await v.tab();
    await a.walkTo('account');
    await a.google('account-google');
    await a.next();
    await a.press(a.overlay.getByRole('button', { name: 'Not now' }));
    await a.page.getByTestId('paywall-switch-account').click();
    await a.page.getByTestId('paywall-google').waitFor();
    await sleep(300);
    same(`${t}: signing out leaves nothing`, await v.stored(a.page), []);
    await v.context.route('**/api/stripe/checkout', (route) => route.fulfill({ status: 502, json: {} }));
    same(`${t}: the next sign-in returns to the paywall`, await a.google('paywall-google'), 'paywall');
    await v.context.close();
  },
};

let crashed = false;
try {
  await Promise.all([serve('free'), serve('paid')]);
  browser = await chromium.launch();
  const QUIET = ['link opened after the flow ended', 'finished in the other tab', 'link opened by an unfinished visitor', 'link opened after closing the paywall', 'both tabs reloaded', 'changed answer, reload before the account step', 'checkout return after someone else left the paywall', 'expiry', 'two tabs', 'sign-out', 'storage refuses the answers', 'another account on the paywall'];
  const attempt = async (mode, name, scenario) => {
    if (args.repro && !/emailed link|reload after Google/.test(name)) return;
    try {
      await scenario(`${mode}, ${name}`);
    } catch (error) {
      checks += 1;
      failures += 1;
      console.log(`FAIL ${mode}, ${name}: ${error.message.split('\n').slice(0, 4).join(' | ')}`);
    }
  };
  const lane = async (jobs) => {
    for (const job of jobs) await attempt(...job);
  };
  const jobs = Object.entries({ free, paid }).flatMap(([mode, all]) => Object.entries(all).map(([name, run]) => [mode, name, run]));
  const isQuiet = ([, name]) => QUIET.includes(name);
  await Promise.all([
    lane(jobs.filter((job) => job[0] === 'free' && !isQuiet(job))),
    lane(jobs.filter((job) => job[0] === 'paid' && !isQuiet(job))),
    ...[0, 1, 2].map((n) => lane(jobs.filter(isQuiet).filter((_, i) => i % 3 === n))),
  ]);
} catch (error) {
  crashed = true;
  console.error(error);
} finally {
  await browser?.close();
  servers.forEach((child) => child.kill('SIGTERM'));
  stub.closeAllConnections();
  stub.close();
}
console.log(`RESULT onboarding-resume: ${checks - failures}/${checks}`);
process.exit(failures === 0 && !crashed ? 0 : 1);
