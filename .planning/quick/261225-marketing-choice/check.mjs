// Run by check.sh, which explains the arguments. Stand-ins: signing in, and failures of the database on request.
import { execFileSync, spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({ options: Object.fromEntries(['rest', 'db', 'on', 'off', 'withdraw', 'paid', 'base', 'shots', 'only'].map((name) => [name, { type: 'string' }])) });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? 'playwright');
const sql = (input) =>
  execFileSync('psql', ['-h', '127.0.0.1', '-p', args.db, '-U', 'postgres', '-d', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1'], { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim();

// --- People, each with an account of their own, so that checks can run side by side ----------------
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const expires = Math.floor(Date.now() / 1000) + 36_000;
const token = (claims) => {
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...claims, exp: expires })}`;
  return `${unsigned}.${createHmac('sha256', process.env.LOCAL_JWT_SECRET).update(unsigned).digest('base64url')}`;
};
const SERVICE_KEY = token({ role: 'service_role' });
const users = new Map();
let people = 0;
function person(...earlier) {
  const id = `00000000-0000-4000-8000-${String((people += 1)).padStart(12, '0')}`;
  const access_token = token({ sub: id, role: 'authenticated', aud: 'authenticated' });
  const user = { id, aud: 'authenticated', role: 'authenticated', email: 'name@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  users.set(`Bearer ${access_token}`, user);
  sql(`delete from auth.users where id = '${id}'; insert into auth.users (id) values ('${id}');`);
  for (const granted of earlier) sql(`insert into marketing_consent_events (user_id, granted, text_version, language, source) values ('${id}', ${granted}, 'draft-1', 'en', 'settings')`);
  return { id, session: { access_token, token_type: 'bearer', expires_in: 36_000, expires_at: expires, refresh_token: 'none', user } };
}
const events = (who) => sql(`select coalesce(string_agg(granted || '|' || language || '|' || source, ' ' order by id), '') from marketing_consent_events where user_id = '${who.id}'`);

/** What goes wrong for whom: `<user id> read|save` → 'error', or 'silent' and 'lost': does the work, then never answers or answers with an error. */
const faults = new Map();
const consentRequests = [];
const proxy = http.createServer((req, res) => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const json = (status, value) => res.writeHead(status, { ...cors, 'content-type': 'application/json' }).end(JSON.stringify(value));
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
  const user = users.get(req.headers.authorization);
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    if (req.url.includes('/logout')) return res.writeHead(204, cors).end();
    if (req.url.includes('/token')) return; // Renewing a session never gets an answer.
    if (req.url.startsWith('/auth/v1/')) return json(user ? 200 : 401, user ?? { code: 401 });
    let fault;
    if (/marketing_consent/.test(req.url)) {
      const save = req.url.includes('/rpc/');
      const id = save ? JSON.parse(body).p_user_id : /eq\.([0-9a-f-]+)/.exec(req.url)[1];
      consentRequests.push(id);
      fault = faults.get(`${id} ${save ? 'save' : 'read'}`);
      if (fault === 'error') return json(500, { message: 'x' });
    }
    const headers = { ...req.headers, host: `127.0.0.1:${args.rest}` };
    if (!user && headers.authorization !== `Bearer ${SERVICE_KEY}`) delete headers.authorization;
    const upstream = http.request({ host: '127.0.0.1', port: args.rest, method: req.method, path: req.url.replace('/rest/v1', ''), headers }, (answer) => {
      if (fault) answer.resume();
      if (fault === 'silent') return;
      if (fault === 'lost') return json(500, { message: 'x' });
      res.writeHead(answer.statusCode, { ...answer.headers, ...cors });
      answer.pipe(res);
    });
    upstream.on('error', () => json(502, {}));
    upstream.end(body);
  });
});
await new Promise((resolve) => proxy.listen(54399, '127.0.0.1', resolve));

// --- The app ----------------------------------------------------------------------------------------
const APPS = { on: ['on', 'production', 3431], preview: ['on', 'preview', 3432], off: ['off', 'production', 3433], withdraw: ['withdraw', 'production', 3435], paid: ['paid', 'production', 3436], ...(args.base && { base: ['base', 'production', 3434] }) };
const servers = Object.values(APPS).map(([build, VERCEL_ENV, port]) =>
  spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(port)], {
    cwd: path.resolve(args[build]),
    env: {
      PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', VERCEL_ENV, NEXT_PUBLIC_ONBOARDING_ENABLED: 'true',
      NEXT_PUBLIC_MARKETING_CHOICE_ENABLED: { on: 'true', paid: 'true', withdraw: 'withdraw' }[build] ?? '', NEXT_PUBLIC_PAYWALL_ENABLED: build === 'paid' ? 'true' : '', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54399',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'placeholder', SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    },
    stdio: 'ignore',
  }),
);
const until = async (ok, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await Promise.resolve().then(ok).catch(() => false)) return true;
  return false;
};

let passed = 0;
let failed = 0;
/** More pages at once overload a small machine. */
let free = 8;
const waiting = [];
async function check(name, ok) {
  if (args.only && !new RegExp(args.only).test(name)) return;
  if (free > 0) free -= 1;
  else await new Promise((resolve) => waiting.push(resolve));
  let result;
  try {
    result = await ok();
  } catch (error) {
    result = error.message.split('\n')[0];
  }
  if (waiting.length) waiting.shift()();
  else free += 1;
  if (result === true) passed += 1;
  else failed += 1;
  console.log(`${result === true ? 'PASS' : 'FAIL'} ${name}${result === true ? '' : ` ${JSON.stringify(result)}`}`);
}

const browser = await chromium.launch();
const pageErrors = [];
const cookie = (app, who) => ({ name: 'sb-127-auth-token', value: `base64-${b64(who.session)}`, url: `http://localhost:${APPS[app][2]}` });
async function open(app, where, who, { language = 'en', width = 390, height = width === 360 ? 740 : 844, appearance = 'light', scale = 1 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.addInitScript(([l, a, account]) => {
    if (sessionStorage.getItem('ready')) return;
    sessionStorage.setItem('ready', '1');
    localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: l, appearance: a }));
    if (account) localStorage.setItem('shoumanwu_onboarding_resume_v3', JSON.stringify({ savedAt: Date.now(), screen: 'account', city: null, interests: ['furniture', 'books'], mobility: 'bike', locationGranted: false }));
  }, [language, appearance, where === 'account']);
  if (who) await context.addCookies([cookie(app, who)]);
  const page = await context.newPage();
  page.consent = [];
  page.on('request', (request) => request.url().includes('marketing-consent') && page.consent.push(request.method()));
  // `waiting`: the service worker is blocked here, in every build alike.
  page.on('pageerror', (error) => !error.message.includes("'waiting'") && pageErrors.push(`${app} ${where}: ${error.message.split('\n')[0]}`));
  page.setDefaultTimeout(8000);
  await page.goto(`http://localhost:${APPS[app][2]}${where === 'account' ? '/?onboarding=resume' : '/settings'}`);
  await page.waitForLoadState('networkidle');
  if (where === 'account') await page.locator('[data-screen="account"]').waitFor();
  else await page.locator('main h1').waitFor();
  return page;
}
const box = (page) => page.getByTestId('marketing-choice');
const goOn = (page) => page.getByTestId('account-continue').click();
const onNext = (page) => until(async () => (await page.getByTestId('onboarding-overlay').getAttribute('data-screen')) === 'alerts');
const TEXT = { en: /^Send me occasional/, it: /^Inviatemi ogni tanto/, zh: /^偶尔给我发送/ };
const toggle = (page, language = 'en') => page.getByRole('checkbox', { name: TEXT[language] });
const section = (page, language = 'en') => page.locator('section', { has: page.getByText(TEXT[language]) }).last();
const flip = (page) => toggle(page).locator('..').click();
const alertIs = (page, words) => until(async () => (await section(page).getByRole('alert').innerText()).includes(words));
/** The toast is what a tap in its middle would hit: nothing lies over it. */
const onTop = (page, id) =>
  page.evaluate((testId) => {
    const element = testId ? document.querySelector(`[data-testid="${testId}"]`) : document.querySelector('ol[tabindex="-1"] li');
    if (!element) return false;
    const { x, y, width, height } = element.getBoundingClientRect();
    return element.closest('li').contains(document.elementFromPoint(x + width / 2, y + height / 2)) || element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  }, id);
/** Buttons on screen that the message touches, and whether it starts below the header. */
const place = (page, id) =>
  page.evaluate((testId) => {
    const message = (testId ? document.querySelector(`[data-testid="${testId}"]`) : document.querySelector('ol[tabindex="-1"] li')).closest('li').getBoundingClientRect();
    const shell = document.querySelector('[data-overlay-shell]');
    const covered = [...shell.querySelectorAll('button, a, input, label')].filter((element) => {
      const box = element.getBoundingClientRect();
      return box.height && box.top < message.bottom && box.bottom > message.top && box.left < message.right && box.right > message.left;
    });
    const header = shell.querySelector('header').getBoundingClientRect();
    return { covered: covered.map((element) => element.textContent.trim() || element.ariaLabel), belowHeader: message.top >= header.bottom, near: message.top - header.bottom < 40 };
  }, id);
const wellPlaced = ({ covered, belowHeader, near }) => covered.length === 0 && belowHeader && near;
const close = (page) => page.context().close();
/** Chromium smooths edges by one level of 255 more or less from run to run; anything that moves differs by far more. */
const sharp = createRequire(import.meta.url)('sharp');
async function alike(a, b) {
  const [one, two] = await Promise.all([a, b].map((picture) => sharp(Buffer.from(picture, 'base64')).raw().toBuffer()));
  return one.length === two.length && one.every((value, index) => Math.abs(value - two[index]) <= 2);
}
const shots = args.shots && path.resolve(args.shots);
if (shots) mkdirSync(shots, { recursive: true });
const LANGUAGES = ['zh', 'en', 'it'];
const LIMIT = 'too many times';

try {
  await Promise.all(Object.values(APPS).map(([, , port]) => until(async () => (await fetch(`http://localhost:${port}/settings`)).ok, 30_000)));

  // --- With 049 ---
  await Promise.all([
    check('box: unticked records nothing', async () => {
      const who = person();
      const page = await open('on', 'account', who);
      await box(page).waitFor();
      if (await box(page).getByRole('checkbox').isChecked()) return 'ticked';
      await goOn(page);
      const ok = (await onNext(page)) && events(who) === '' && page.consent.join() === 'GET';
      await close(page);
      return ok;
    }),
    ...LANGUAGES.map((language) =>
      check(`box: a tick is recorded in the language shown (${language}), then never asked again`, async () => {
        const who = person();
        let page = await open('on', 'account', who, { language });
        await box(page).click();
        await goOn(page);
        const recorded = (await onNext(page)) && (await until(() => events(who) === `true|${language}|onboarding`));
        const quiet = (await page.getByTestId('marketing-choice-error').count()) === 0;
        await close(page);
        page = await open('on', 'account', who, { language });
        const gone = (await box(page).count()) === 0;
        await goOn(page);
        await onNext(page);
        const kept = events(who) === `true|${language}|onboarding`;
        await close(page);
        return (recorded && quiet && gone && kept) || { recorded, quiet, gone, kept, events: events(who) };
      }),
    ),
    check('box: a failed save goes on, and the message is on top for 6 s', async () => {
      const who = person();
      faults.set(`${who.id} save`, 'error');
      const page = await open('on', 'account', who, { width: 360, scale: 2 });
      await box(page).click();
      await goOn(page);
      const moved = await onNext(page);
      const message = page.getByTestId('marketing-choice-error');
      await message.waitFor();
      const start = Date.now();
      await new Promise((r) => setTimeout(r, 300));
      const top = await onTop(page, 'marketing-choice-error');
      if (shots) await page.screenshot({ path: `${shots}/toast-choice.png` });
      await message.waitFor({ state: 'detached' });
      const seconds = (Date.now() - start) / 1000;
      await close(page);
      return (moved && top && seconds > 5 && seconds < 7.5 && events(who) === '') || { moved, top, seconds };
    }),
    check('box: not offered when the choice cannot be read', async () => {
      const who = person();
      faults.set(`${who.id} read`, 'error');
      const page = await open('on', 'account', who);
      const none = (await until(() => consentRequests.includes(who.id))) && (await box(page).count()) === 0;
      await goOn(page);
      const moved = await onNext(page);
      await close(page);
      return none && moved;
    }),
    check('box: signing out in between leaves no box and no record', async () => {
      const who = person();
      const page = await open('on', 'account', who);
      await box(page).click();
      await page.getByTestId('account-switch').click();
      const gone = (await until(async () => (await box(page).count()) === 0)) && (await page.getByTestId('account-google').isVisible());
      await close(page);
      return gone && events(who) === '';
    }),
    check('settings: switch on, off, reload', async () => {
      const who = person();
      const page = await open('on', 'settings', who);
      await flip(page);
      const on = await until(() => events(who) === 'true|en|settings');
      await until(() => toggle(page).isEnabled());
      await page.reload();
      const kept = await until(() => toggle(page).isChecked());
      await flip(page);
      const off = await until(() => events(who) === 'true|en|settings false|en|settings');
      await close(page);
      return (on && kept && off) || { on, kept, off };
    }),
    check('settings: the eleventh yes of a day is refused in plain words, withdrawing never', async () => {
      const who = person(...Array.from({ length: 19 }, (_, i) => i % 2 === 0));
      let page = await open('on', 'settings', who);
      await until(() => toggle(page).isEnabled());
      // Ten yes, the last one still standing: withdrawing works.
      const standing = await toggle(page).isChecked();
      await flip(page);
      const withdrew = await until(() => events(who).split(' ').length === 20);
      await until(() => toggle(page).isEnabled());
      await flip(page);
      const told = await alertIs(page, LIMIT);
      const back = !(await toggle(page).isChecked()) && (await toggle(page).isEnabled());
      if (shots) await section(page).screenshot({ path: `${shots}/limit-en.png` });
      await close(page);
      page = await open('on', 'account', who);
      await box(page).click();
      await goOn(page);
      const inIntro = await until(async () => (await page.getByTestId('marketing-choice-error').innerText()).includes(LIMIT));
      await close(page);
      const rows = events(who).split(' ').length;
      return (standing && withdrew && told && back && inIntro && rows === 20) || { standing, withdrew, told, back, inIntro, rows };
    }),
    check('settings: failed save goes back, and withdrawing works on the next try', async () => {
      const who = person(true);
      faults.set(`${who.id} save`, 'error');
      const page = await open('on', 'settings', who);
      await until(() => toggle(page).isChecked());
      await flip(page);
      const told = (await alertIs(page, 'Could not save your choice')) && (await toggle(page).isChecked());
      faults.delete(`${who.id} save`);
      await flip(page);
      const done = await until(() => events(who).endsWith('false|en|settings'));
      await close(page);
      return told && done;
    }),
    check('settings: a save without an answer shows what is stored', async () => {
      const who = person(true);
      faults.set(`${who.id} save`, 'silent');
      const page = await open('on', 'settings', who);
      await until(() => toggle(page).isChecked());
      await flip(page);
      const locked = await toggle(page).isDisabled();
      const right = (await until(() => toggle(page).isEnabled(), 14_000)) && !(await toggle(page).isChecked()) && (await section(page).getByRole('alert').count()) === 0;
      await close(page);
      return (locked && right) || { locked, right };
    }),
    check('a yes that was stored although an error came back counts as stored, in both places', async () => {
      const [first, second] = [person(), person()];
      for (const who of [first, second]) faults.set(`${who.id} save`, 'lost');
      const settings = await open('on', 'settings', first);
      await flip(settings);
      const on = (await until(() => toggle(settings).isEnabled())) && (await toggle(settings).isChecked()) && (await section(settings).getByRole('alert').count()) === 0;
      await close(settings);
      const intro = await open('on', 'account', second);
      await box(intro).click();
      await goOn(intro);
      await onNext(intro);
      await intro.waitForLoadState('networkidle');
      const quiet = (await intro.getByTestId('marketing-choice-error').count()) === 0;
      await close(intro);
      return (on && quiet && events(first) !== '' && events(second) !== '') || { on, quiet };
    }),
    check('a page with an older wording cannot record a yes, and says so', async () => {
      const who = person();
      const page = await open('on', 'account', who);
      await page.route('**/api/user/marketing-consent', (route) => route.continue({ postData: route.request().postData().replace('draft-1', 'draft-0') }));
      await box(page).click();
      await goOn(page);
      await page.getByTestId('marketing-choice-error').waitFor();
      await close(page);
      return events(who) === '';
    }),
    ...[[360, 740], [390, 844], [1280, 900]].flatMap(([width, height]) =>
      LANGUAGES.map((language) =>
        check(`the message covers no button on the next step and on the paywall (${language}, ${width} px)`, async () => {
          const who = person();
          faults.set(`${who.id} save`, 'error');
          const page = await open('paid', 'account', who, { language, width, height });
          await box(page).click();
          await goOn(page);
          await page.getByTestId('marketing-choice-error').waitFor();
          const alerts = await place(page, 'marketing-choice-error');
          if (shots && language === 'it') await page.screenshot({ path: `${shots}/message-alerts-${width}.png` });
          await page.getByRole('button', { name: { en: 'Not now', it: 'Non ora', zh: '暂不开启' }[language] }).click();
          await page.locator('[data-screen="paywall"]').waitFor();
          await page.getByTestId('paywall-cta').waitFor();
          const paywall = await place(page, 'marketing-choice-error');
          if (shots && language === 'it') await page.screenshot({ path: `${shots}/message-paywall-${width}.png` });
          await close(page);
          return (wellPlaced(alerts) && wellPlaced(paywall)) || { alerts, paywall };
        }),
      ),
    ),
    check('after the switch-off: no question, but whoever agreed can withdraw', async () => {
      const [agreed, never] = [person(true), person()];
      let page = await open('withdraw', 'settings', never);
      const hidden = (await page.getByText(TEXT.en).count()) === 0;
      await close(page);
      page = await open('withdraw', 'account', never);
      const noBox = (await box(page).count()) === 0 && page.consent.length === 0;
      await close(page);
      page = await open('withdraw', 'settings', agreed);
      await flip(page);
      const withdrew = await until(() => events(agreed) === 'true|en|settings false|en|settings');
      const locked = await until(async () => (await toggle(page).isDisabled()) && !(await toggle(page).isChecked()));
      await close(page);
      return (hidden && noBox && withdrew && locked) || { hidden, noBox, withdrew, locked };
    }),
    check('settings: unreadable offers a retry, 44 px high', async () => {
      const who = person(true);
      faults.set(`${who.id} read`, 'error');
      const page = await open('on', 'settings', who);
      const told = await alertIs(page, 'Could not load your choice');
      const retry = section(page).getByRole('button', { name: 'Retry' });
      const { height } = await retry.boundingBox();
      faults.delete(`${who.id} read`);
      await retry.click();
      const back = await until(() => toggle(page).isChecked());
      await close(page);
      return (told && height >= 44 && back) || { told, height, back };
    }),
    check('settings: a page left open refuses to choose for the next person', async () => {
      const [first, second] = [person(true), person(true)];
      const page = await open('on', 'settings', first);
      await until(() => toggle(page).isChecked());
      // As if the account had been changed in another tab a moment ago.
      await page.context().addCookies([cookie('on', second)]);
      const answer = page.waitForResponse((response) => response.request().method() === 'PUT');
      await flip(page);
      const status = (await answer).status();
      const untouched = events(first) === 'true|en|settings' && events(second) === 'true|en|settings';
      await close(page);
      return (status === 409 && untouched) || { status, untouched };
    }),
    check('settings: signed out there is no section and no request', async () => {
      const page = await open('on', 'settings', null);
      const ok = (await page.getByText(TEXT.en).count()) === 0 && page.consent.length === 0;
      await close(page);
      return ok;
    }),
    check('settings: switches are at least 44 px high', async () => {
      const page = await open('on', 'settings', person());
      const heights = await page.locator('main label:has(input.sr-only)').evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().height));
      await close(page);
      return (heights.length >= 2 && heights.every((height) => height >= 44)) || heights;
    }),
    check('preview: records nothing, the switch goes back', async () => {
      const who = person();
      const page = await open('preview', 'settings', who);
      await flip(page);
      const back = (await until(async () => (await toggle(page).isEnabled()) && !(await toggle(page).isChecked()))) && page.consent.join() === 'GET,PUT';
      await close(page);
      return back && events(who) === '';
    }),
    check('deleting the account deletes the record', async () => {
      const who = person(true, false);
      sql(`delete from auth.users where id = '${who.id}'`);
      return sql(`select count(*) from marketing_consent_events where user_id = '${who.id}'`) === '0';
    }),
    ...['on', 'off'].map((app) =>
      check(`sign-out error in the introduction is on top (flag ${app})`, async () => {
        const who = person();
        const page = await open(app, 'account', who, { width: 360, scale: 2 });
        // The session has just expired and cannot be renewed: then nobody can be signed out.
        const expired = { session: { ...who.session, expires_at: 1, expires_in: 0 } };
        await page.context().addCookies([cookie(app, expired)]);
        await page.getByTestId('account-switch').click();
        await page.getByText('Could not sign out', { exact: false }).first().waitFor();
        await new Promise((r) => setTimeout(r, 300));
        const top = (await onTop(page)) && wellPlaced(await place(page));
        if (shots && app === 'off') await page.screenshot({ path: `${shots}/toast-signout.png` });
        await close(page);
        return top;
      }),
    ),
  ]);

  // --- Every size, language and appearance ---
  const looks = LANGUAGES.flatMap((language) => [360, 390].flatMap((width) => ['light', 'dark'].map((appearance) => ({ language, width, appearance }))));
  for (let i = 0; i < looks.length; i += 4) {
    await Promise.all(
      looks.slice(i, i + 4).map(async (look) => {
        const name = `${look.language}-${look.width}-${look.appearance}`;
        const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
        await check(`looks ${name}: box and section are there, nothing is cut off`, async () => {
          const account = await open('on', 'account', person(), look);
          await box(account).waitFor();
          await account.evaluate(() => document.fonts.ready);
          const area = await box(account).boundingBox();
          const inside = area.y + area.height <= (await account.getByTestId('account-continue').boundingBox()).y;
          if (shots) await account.screenshot({ path: `${shots}/account-${name}.png` });
          const settings = await open('on', 'settings', person(), look);
          await until(() => toggle(settings, look.language).isEnabled());
          await settings.locator('main section', { has: settings.getByText(TEXT[look.language]) }).last().scrollIntoViewIfNeeded();
          await toggle(settings, look.language).evaluate((element) => element.scrollIntoView({ block: 'center' }));
          if (shots) await settings.screenshot({ path: `${shots}/settings-${name}.png` });
          const wide = [await fits(account), await fits(settings)];
          await close(account);
          await close(settings);
          return (inside && area.height >= 44 && wide.every(Boolean)) || { area, inside, wide };
        });
        await check(`looks ${name}: flag off shows and requests nothing${args.base ? ', same pixels as before' : ''}`, async () => {
          const who = person(true);
          const pictures = {};
          for (const app of args.base ? ['off', 'base'] : ['off']) {
            for (const where of ['account', 'settings']) {
              const page = await open(app, where, who, { ...look, ...(where === 'settings' && { height: 2400 }) });
              await page.evaluate(() => document.fonts.ready);
              if ((await page.getByText(TEXT[look.language]).count()) || page.consent.length) return `${app} ${where}: shown or requested`;
              pictures[`${app} ${where}`] = (await page.screenshot({ fullPage: true, animations: 'disabled' })).toString('base64');
              await close(page);
            }
          }
          const differs = [];
          for (const where of args.base ? ['account', 'settings'] : []) if (!(await alike(pictures[`off ${where}`], pictures[`base ${where}`]))) differs.push(where);
          if (differs.length && shots) for (const key of Object.keys(pictures)) writeFileSync(`${shots}/diff-${name}-${key.replace(' ', '-')}.png`, Buffer.from(pictures[key], 'base64'));
          return differs.length === 0 || { differs };
        });
      }),
    );
  }

  // --- Without 049, as on production today ---
  const everyone = person();
  sql(`drop table marketing_consent_events, onboarding_funnel_daily; drop function set_marketing_consent, record_onboarding_moves; notify pgrst, 'reload schema'`);
  await until(async () => (await fetch(`http://127.0.0.1:${args.rest}/marketing_consent_events`, { headers: { authorization: `Bearer ${SERVICE_KEY}` } })).status === 404, 15_000);
  await Promise.all(
    ['on', 'off'].flatMap((app) => [
      check(`without 049, flag ${app}: introduction without a box, and it goes on`, async () => {
        const page = await open(app, 'account', everyone);
        const none = (await box(page).count()) === 0;
        await goOn(page);
        const moved = await onNext(page);
        const requests = page.consent.join();
        await close(page);
        return (none && moved && requests === (app === 'on' ? 'GET' : '')) || { none, moved, requests };
      }),
      check(`without 049, flag ${app}: settings without the section`, async () => {
        const page = await open(app, 'settings', everyone);
        const none = await until(async () => (await page.getByText(TEXT.en).count()) === 0);
        const others = await page.getByText('Do Not Disturb').count() >= 0 && (await page.getByText('Manage alerts').isVisible());
        await close(page);
        return none && others;
      }),
    ]),
  );
  await check('without 049: a yes sent all the same is refused, not counted as agreed', async () => {
    const page = await open('on', 'settings', everyone);
    const answer = await page.evaluate(async (userId) => {
      const response = await fetch('/api/user/marketing-consent', { method: 'PUT', body: JSON.stringify({ granted: true, language: 'en', source: 'settings', textVersion: 'draft-1', userId }) });
      return [response.status, await response.json()];
    }, everyone.id);
    await close(page);
    return JSON.stringify(answer) === '[503,{"stored":false,"reason":"not_ready"}]' || answer;
  });
  await check('no page threw an error', () => pageErrors.length === 0 || [...new Set(pageErrors)]);
} finally {
  await browser.close();
  servers.forEach((server) => server.kill());
  proxy.close();
  proxy.closeAllConnections();
}
console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
