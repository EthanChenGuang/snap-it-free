// Usage: node controls-check.mjs <postgrest port> <postgres port> [--shots]   (needs LOCAL_JWT_SECRET, and a production
// build made with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 and any NEXT_PUBLIC_VAPID_PUBLIC_KEY)
// Uses every control of alerts and notifications in Settings the way a person does, in Chromium at 390 px: real app,
// real /api/ routes, real row level security in a throwaway local database without migration 040, as on production.
// Stand-ins: signing in, and the push service of the browser.
import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium, devices } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const [restPort, dbPort, shotsWanted] = process.argv.slice(2);
const sql = (input) =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', dbPort, '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], {
    input, encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'postgres' }, stdio: ['pipe', 'pipe', 'ignore'],
  }).trim();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [USER, OTHER] = [id(1), id(2)];
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expires = Math.floor(Date.now() / 1000) + 36_000;
const sessions = new Map();
function sessionOf(sub, email) {
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: expires })}`;
  const access_token = `${unsigned}.${createHmac('sha256', process.env.LOCAL_JWT_SECRET).update(unsigned).digest('base64url')}`;
  const user = { id: sub, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const session = { access_token, token_type: 'bearer', expires_in: 36_000, expires_at: expires, refresh_token: 'none', user };
  sessions.set(`Bearer ${access_token}`, session);
  return session;
}
const session = sessionOf(USER, 'nobody@example.invalid');
const otherSession = sessionOf(OTHER, 'other@example.invalid');

/** While true, the sign-in service never answers a logout. */
let logoutHangs = false;
const proxy = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  if (logoutHangs && req.url.includes('/logout')) return;
  if (req.url.startsWith('/auth/v1/')) {
    // The code of an email always signs in the other person.
    const answer = req.url.includes('/otp') ? {} : req.url.includes('/verify') ? otherSession : sessions.get(req.headers.authorization)?.user;
    return res.writeHead(answer ? 200 : 401, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(answer ?? { code: 401 }));
  }
  const headers = { ...req.headers, host: `127.0.0.1:${restPort}` };
  if (!sessions.has(headers.authorization)) delete headers.authorization;
  const upstream = http.request({ host: '127.0.0.1', port: restPort, method: req.method, path: req.url.replace('/rest/v1', ''), headers }, (answer) => {
    res.writeHead(answer.statusCode, { ...answer.headers, ...cors });
    answer.pipe(res);
  });
  req.pipe(upstream);
});
await new Promise((resolve) => proxy.listen(54399, '127.0.0.1', resolve));

const reset = () => sql(`
  truncate alerts, push_subscriptions, user_notification_prefs, listings cascade; delete from auth.users;
  insert into auth.users (id) values ('${USER}'), ('${OTHER}');`);
const stored = () => sql(`select coalesce(string_agg(coalesce(keyword, '-') || '|' || coalesce(zone::text, '-') || '|' || enabled, ' ' order by created_at), '') from alerts`);
const seedAlert = (keyword, zone = null, enabled = true) =>
  sql(`insert into alerts (user_id, keyword, zone, enabled, created_at) values ('${USER}', ${keyword ? `'${keyword}'` : 'null'}, ${zone ? `'${zone}'` : 'null'}, ${enabled}, now() - interval '3 days');`);

const BASE = 'http://localhost:3423';
const { PATH, HOME } = process.env;
const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3423'], {
  env: { PATH, HOME, NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54399', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder' },
  stdio: 'ignore',
});
const until = async (ok, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await Promise.resolve().then(ok).catch(() => false)) return true;
  return false;
};
let failed = 0;
let passed = 0;
async function check(name, ok) {
  let result = false;
  let detail = '';
  try {
    result = await ok();
  } catch (error) {
    detail = error.message.split('\n')[0];
  }
  if (result === true) passed += 1;
  else failed += 1;
  console.log(`${result === true ? 'PASS' : 'FAIL'} ${name}${result === true ? '' : ` ${detail || JSON.stringify(result)}`}`);
}
const browser = await chromium.launch();
const folder = path.dirname(new URL(import.meta.url).pathname);

/** push: 'on' = this browser holds a device, 'off' = none yet, 'none' = no push in this browser, 'no-worker' = the worker never starts */
async function open(at, { language = 'en', signedIn = true, push = 'off', permission = 'granted', iphone = false, dismissed = false } = {}) {
  await Promise.all(browser.contexts().map((context) => context.close()));
  const { userAgent } = devices['iPhone 14'];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce', serviceWorkers: 'block', ...(iphone && { userAgent, hasTouch: true, isMobile: true }) });
  await context.addInitScript(([l, p, allowed, gone]) => {
    localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: l, appearance: 'light' }));
    if (gone) localStorage.setItem('shoumanwu_ios_push_dismissed', '1');
    if (p === 'none') {
      delete window.PushManager;
      return;
    }
    const device = (endpoint) => ({ endpoint, toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }), unsubscribe: async () => (sessionStorage.removeItem('device'), true) });
    if (p === 'on' && !sessionStorage.getItem('started')) sessionStorage.setItem('device', 'https://push.example.invalid/old');
    sessionStorage.setItem('started', '1');
    const current = () => (sessionStorage.getItem('device') ? device(sessionStorage.getItem('device')) : null);
    const registration = { pushManager: {
      getSubscription: async () => current(),
      subscribe: async () => (current() ?? (sessionStorage.setItem('device', `https://push.example.invalid/${Math.random()}`), current())),
    } };
    const working = p !== 'no-worker';
    window.PushManager = class {};
    window.Notification = { permission: allowed, requestPermission: async () => allowed };
    Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => {}, addEventListener() {}, ready: working ? Promise.resolve(registration) : new Promise(() => {}), getRegistration: async () => (working ? registration : undefined) } });
  }, [language, push, permission, dismissed]);
  if (signedIn) await context.addCookies([{ name: 'sb-127-auth-token', value: `base64-${b64(session)}`, url: BASE }]);
  const page = await context.newPage();
  page.on('dialog', (dialog) => dialog.accept());
  page.setDefaultTimeout(3000);
  await page.goto(BASE + at);
  await page.waitForLoadState('networkidle');
  return page;
}
const text = (page) => page.locator('main').innerText();
const says = (page, words) => until(async () => (await text(page)).includes(words));
const pushSwitch = (page) => page.getByRole('checkbox', { name: /^Push notifications/ });
const dndSwitch = (page) => page.getByRole('checkbox', { name: /^Do Not Disturb/ });
const flip = (toggle) => toggle.locator('..').click();
const sheet = (page) => page.getByRole('dialog');
async function create(page, keyword, city) {
  await page.getByRole('button', { name: 'Add alert' }).first().click();
  if (keyword) await sheet(page).getByRole('textbox').fill(keyword);
  if (city) await sheet(page).getByRole('button', { name: city, exact: true }).click();
  await sheet(page).getByRole('button', { name: 'Save alert' }).click();
}
async function menu(page, index, action) {
  await page.getByRole('button', { name: 'Alert actions' }).nth(index).click();
  await page.getByRole('button', { name: action, exact: true }).click();
}
const devicesOf = (who) => Number(sql(`select count(*) from push_subscriptions where user_id = '${who}'`));
const quiet = () => sql('select dnd_enabled, quiet_start, quiet_end from user_notification_prefs');

try {
  await until(async () => (await fetch(`${BASE}/settings`)).ok, 30_000);
  let page;

  // --- Visitor
  reset();
  page = await open('/settings?tab=alerts', { signedIn: false });
  await check('visitor: push is off and says to sign in', async () => (await pushSwitch(page).isDisabled()) && (await text(page)).split('Sign in to create and manage alerts').length === 3);
  await check('visitor: "Add alert" asks to sign in', async () => {
    await page.getByRole('button', { name: 'Add alert' }).click();
    return until(() => page.getByText('Sign in to create alerts').isVisible());
  });

  // --- Alerts
  page = await open('/settings?tab=alerts');
  await check('?tab=alerts opens the new alert', () => until(() => sheet(page).isVisible()));
  await check('an empty alert is refused with a reason', async () => {
    await sheet(page).getByRole('button', { name: 'Save alert' }).click();
    return until(() => sheet(page).getByText('Enter a keyword or select a city').isVisible());
  });
  await check('cancel closes it', async () => {
    await sheet(page).getByRole('button', { name: 'Cancel' }).click();
    return until(async () => (await sheet(page).count()) === 0);
  });
  await check('create: keyword, all cities', async () => (await create(page, 'letto'), until(() => stored() === 'letto|-|true')) );
  await check('create: keyword and city', async () => {
    await until(async () => (await sheet(page).count()) === 0);
    await create(page, 'sedia', 'Padova');
    return until(() => stored().includes('@city:padova@sedia'));
  });
  await check('create: city only', async () => {
    await until(async () => (await sheet(page).count()) === 0);
    await create(page, null, 'Verona');
    return until(() => stored().endsWith('@city:verona@|-|true'));
  });
  seedAlert('tavolo', 'mestre_marghera');
  page = await open('/settings');
  await check('the list shows keyword, city, zone and "All cities", no raw prefix', async () => {
    const shown = await text(page);
    return ['letto', 'sedia', 'Padova', 'Verona', 'tavolo', 'Mestre-Marghera', 'All cities'].every((word) => shown.includes(word)) && !shown.includes('@city') && !shown.includes('：');
  });
  await check('alerts without push say where matches appear', () => says(page, 'Without push, new matches still appear'));
  await check('pause', async () => (await menu(page, 0, 'Pause'), (await until(() => stored().includes('@city:verona@|-|false') || /\|false/.test(stored()))) && says(page, 'PAUSED')) );
  await check('pausing keeps keyword, city and zone', () => stored().replace('false', 'true') === 'tavolo|mestre_marghera|true letto|-|true @city:padova@sedia|-|true @city:verona@|-|true' || stored());
  await check('resume', async () => (await menu(page, 0, 'Resume'), until(() => !stored().includes('false'))));
  await check('delete', async () => (await menu(page, 0, 'Delete'), until(() => stored().split(' ').length === 3)));
  seedAlert('quarto');
  seedAlert('quinto');
  page = await open('/settings');
  await check('a sixth alert is refused, in the language of the person', async () => {
    await create(page, 'sesto');
    return until(() => sheet(page).getByText('You reached the limit of 5 active alerts').isVisible());
  });
  seedAlert('pausato', null, false);
  page = await open('/settings');
  await check('resuming a sixth is refused, in the language of the person', async () => {
    const cards = page.getByRole('button', { name: 'Alert actions' });
    for (let index = 0; index < (await cards.count()); index += 1) {
      await cards.nth(index).click();
      const resume = page.getByRole('button', { name: 'Resume', exact: true });
      if (await resume.count()) {
        await resume.click();
        return says(page, 'You reached the limit of 5 active alerts');
      }
      await cards.nth(index).click();
    }
    return 'no paused alert found';
  });
  await check('an alert that cannot be changed says so', async () => {
    await page.route('**/api/alerts/*', (route) => route.abort());
    await menu(page, 0, 'Pause').catch(() => {});
    const paused = await says(page, 'Could not update alert');
    await menu(page, 0, 'Delete');
    return paused && says(page, 'Could not delete alert');
  });
  for (const [name, answer] of [['error', (route) => route.fulfill({ status: 500, body: '{}' })], ['no connection', (route) => route.abort()]]) {
    page = await open('/privacy');
    await page.route('**/api/alerts', answer);
    await page.goto(`${BASE}/settings`);
    await check(`alerts that cannot be read (${name}) are not shown as none`, async () => (await says(page, 'Could not load alerts')) && !(await text(page)).includes('No alerts yet'));
  }

  // --- Push
  reset();
  seedAlert('letto');
  page = await open('/settings');
  await check('push on: saved for this person, and the note about push goes', async () => {
    await flip(pushSwitch(page));
    return (await until(async () => (await pushSwitch(page).isChecked()) && devicesOf(USER) === 1)) && until(async () => !(await text(page)).includes('Without push, new'));
  });
  await check('push stays on after a reload', async () => (await page.reload(), until(() => pushSwitch(page).isChecked())));

  // --- Quiet hours
  await check('quiet hours on, 22:00 to 08:00 by default', async () => {
    await flip(dndSwitch(page));
    return until(() => quiet() === 't|22:00:00|08:00:00');
  });
  await check('quiet hours past midnight, kept after a reload', async () => {
    await page.getByLabel('Start').fill('23:30');
    await page.getByLabel('End').fill('07:15');
    await until(() => quiet() === 't|23:30:00|07:15:00');
    await page.reload();
    await until(() => page.getByLabel('Start').isVisible());
    return [quiet(), await page.getByLabel('Start').inputValue(), await page.getByLabel('End').inputValue()].join() === 't|23:30:00|07:15:00,23:30,07:15';
  });
  await check('quick changes: the last one wins, also when an earlier request is slower', async () => {
    let first = true;
    await page.route('**/api/user/notification-prefs', async (route) => {
      if (first) {
        first = false;
        await new Promise((r) => setTimeout(r, 600));
      }
      await route.continue();
    });
    await page.getByLabel('Start').fill('21:00');
    await page.getByLabel('Start').fill('21:45');
    await page.waitForTimeout(1200);
    return quiet() === 't|21:45:00|07:15:00' || quiet();
  });
  await check('a half-typed time is not an error', async () => {
    await page.getByLabel('Start').fill('');
    await page.waitForTimeout(400);
    return !(await text(page)).includes('Could not save quiet hours');
  });
  await check('quiet hours that cannot be read are not replaced by the defaults', async () => {
    const before = quiet();
    await page.route('**/api/user/notification-prefs', (route) => (route.request().method() === 'GET' ? route.fulfill({ status: 500, body: '{}' }) : route.continue()));
    await page.reload();
    await until(() => pushSwitch(page).isChecked());
    await page.waitForTimeout(300);
    return (await dndSwitch(page).count()) === 0 && quiet() === before;
  });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await check('push off: removed for this person', async () => {
    await flip(pushSwitch(page));
    return (await until(() => devicesOf(USER) === 0)) && !(await pushSwitch(page).isChecked());
  });

  // --- Push that does not work
  page = await open('/settings', { permission: 'denied' });
  await check('permission refused: stays off and says why', async () => (await flip(pushSwitch(page)), (await says(page, 'permission denied')) && !(await pushSwitch(page).isChecked())));
  page = await open('/settings', { push: 'none' });
  await check('browser without push says so', async () => (await says(page, 'not supported in this browser')) && pushSwitch(page).isDisabled());
  page = await open('/settings', { push: 'no-worker' });
  await check('without a service worker the switch still answers', async () => {
    await flip(pushSwitch(page));
    return until(async () => (await text(page)).includes('Could not enable push'), 14_000);
  });
  sql(`insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ('${OTHER}', 'https://push.example.invalid/old', 'p', 'a');`);
  page = await open('/settings', { push: 'on' });
  await check('a device of somebody else is not shown as "on"', async () => (await page.waitForTimeout(500), !(await pushSwitch(page).isChecked())));
  sql(`insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ('${USER}', 'https://push.example.invalid/old', 'p', 'a');`);
  page = await open('/settings', { push: 'on' });
  await check('the own device is shown as "on"', () => until(() => pushSwitch(page).isChecked()));

  const guide = () => until(() => page.getByRole('dialog').isVisible());
  page = await open('/settings', { iphone: true, push: 'none' });
  await check('iPhone in a browser tab: asks to install, and the button opens the guide', async () => {
    if (!(await says(page, 'add the app to your Home Screen'))) return false;
    if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
    await until(async () => (await page.getByRole('dialog').count()) === 0);
    await page.getByRole('button', { name: 'Install app' }).click();
    return guide();
  });
  page = await open('/settings', { iphone: true, push: 'none', dismissed: true });
  await check('iPhone after "Continue without push": the guide can still be opened', async () => {
    if ((await text(page)).includes('not supported in this browser')) return 'says "not supported"';
    await page.getByRole('button', { name: 'Install app' }).click();
    return guide();
  });

  // --- Another person on the same page, by email code
  const signOutHere = async () => {
    await page.getByRole('button', { name: 'Sign out' }).click();
    return until(async () => !(await page.evaluate(() => document.cookie.includes('auth-token'))));
  };
  async function signInAsOther(open) {
    await open.click();
    await page.getByRole('dialog').locator('input[type="email"]').fill('other@example.invalid');
    await page.getByRole('dialog').locator('button[type="submit"]').click();
    await page.getByRole('dialog').locator('input[autocomplete="one-time-code"]').fill('123456');
    await page.getByRole('dialog').locator('button[type="submit"]').click();
    return until(async () => (await text(page)).includes('other@example.invalid'));
  }
  for (const [name, answer] of [
    ['slow', async (route) => (await new Promise((r) => setTimeout(r, 1500)), route.continue().catch(() => {}))],
    ['refused', (route) => route.fulfill({ status: 500, body: '{}' })],
  ]) {
    reset();
    seedAlert('segreto');
    page = await open('/settings');
    await check(`next person, list ${name}: nothing of the previous one at any moment`, async () => {
      if (!(await says(page, 'segreto')) || !(await signOutHere())) return 'not signed out';
      if ((await text(page)).includes('segreto')) return 'shown to a visitor';
      await page.route('**/api/alerts', answer);
      await page.evaluate(() => {
        window.leaks = 0;
        new MutationObserver(() => { if (document.body.innerText.includes('segreto')) window.leaks += 1; }).observe(document.body, { childList: true, subtree: true, characterData: true });
      });
      if (!(await signInAsOther(page.locator('main').getByRole('button', { name: 'Sign in' }).first()))) return 'not signed in';
      const none = (await text(page)).includes('No alerts yet');
      const settled = await says(page, name === 'slow' ? 'No alerts yet' : 'Could not load alerts');
      return !none && settled && (await page.evaluate(() => window.leaks)) === 0 && !(await text(page)).includes('segreto');
    });
  }
  reset();
  page = await open('/settings', { signedIn: false });
  await check('signing in from "Add alert" goes on to the new alert, and saves it for this person', async () => {
    if (!(await signInAsOther(page.getByRole('button', { name: 'Add alert' })))) return 'not signed in';
    if (!(await until(() => sheet(page).getByText('New alert').isVisible()))) return 'form not open';
    await sheet(page).getByRole('textbox').fill('letto');
    await sheet(page).getByRole('button', { name: 'Save alert' }).click();
    return until(() => sql(`select keyword from alerts where user_id = '${OTHER}'`) === 'letto');
  });

  // --- Quiet hours that still wait
  const slowSaves = async () => {
    reset();
    sql(`insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ('${USER}', 'https://push.example.invalid/old', 'p', 'a');
      insert into user_notification_prefs (user_id, dnd_enabled, quiet_start, quiet_end) values ('${USER}', true, '23:00', '06:00');`);
    page = await open('/settings', { push: 'on' });
    await page.route('**/api/user/notification-prefs', async (route) => {
      if (route.request().method() === 'PATCH') await new Promise((r) => setTimeout(r, 800));
      await route.continue().catch(() => {});
    });
    await page.getByLabel('Start').fill('21:00');
    await page.getByLabel('End').fill('09:30');
  };
  const hoursOf = (who) => sql(`select coalesce((select quiet_start || '-' || quiet_end from user_notification_prefs where user_id = '${who}'), 'none')`);
  await check('leaving Settings right after two changes stores both, and coming back shows them', async () => {
    await slowSaves();
    await page.locator('nav a[href="/"]').click();
    await page.waitForURL(`${BASE}/`);
    await page.locator('nav a[href="/settings"]').click();
    if (!(await until(() => page.getByLabel('Start').isVisible(), 6000))) return 'not shown again';
    return [hoursOf(USER), await page.getByLabel('Start').inputValue(), await page.getByLabel('End').inputValue()].join() === '21:00:00-09:30:00,21:00,09:30' || hoursOf(USER);
  });
  await check('another person signed in meanwhile never gets them', async () => {
    await slowSaves();
    if (!(await signOutHere()) || !(await signInAsOther(page.locator('main').getByRole('button', { name: 'Sign in' }).first()))) return 'account not changed';
    await page.waitForTimeout(2500);
    return hoursOf(OTHER) === 'none' || hoursOf(OTHER);
  });

  // --- Signing out without an answer
  reset();
  page = await open('/settings');
  await check('a sign-in service that never answers: signed out here after a few seconds', async () => {
    logoutHangs = true;
    await page.getByRole('button', { name: 'Sign out' }).click();
    if (!(await until(() => page.getByRole('button', { name: 'Loading' }).isDisabled()))) return 'no sign of it';
    const out = await until(async () => !(await page.evaluate(() => document.cookie.includes('auth-token'))), 7000);
    logoutHangs = false;
    return out && until(() => page.locator('main').getByRole('button', { name: 'Sign in' }).first().isVisible());
  });

  // --- Layout
  reset();
  seedAlert('letto');
  seedAlert('@city:padova@');
  for (const language of ['zh', 'en', 'it']) {
    page = await open('/settings', { language });
    await check(`${language}: nothing wider than the screen, no sound switch`, async () =>
      (await page.evaluate(() => document.documentElement.scrollWidth <= 390)) && !/声音|sound|sonori/i.test(await text(page)));
    if (shotsWanted) {
      await page.locator('#zones').scrollIntoViewIfNeeded();
      const box = await page.locator('#zones').boundingBox();
      await page.locator('.app-main').evaluate((main, by) => main.scrollBy(0, by), box.y - 420);
      await page.waitForTimeout(200);
      await page.screenshot({ path: path.join(folder, `alerts-${language}.jpg`), type: 'jpeg', quality: 45 });
    }
  }
} finally {
  await browser.close();
  app.kill();
  proxy.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
