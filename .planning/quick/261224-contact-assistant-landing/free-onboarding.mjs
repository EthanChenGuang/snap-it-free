// Free-mode onboarding walk (onboarding flag on, paywall flag off). Usage: node free-onboarding.mjs --url URL --out DIR
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE);
const opt = (name) => process.argv[process.argv.indexOf(`--${name}`) + 1];
const url = opt('url');
const out = opt('out');
mkdirSync(out, { recursive: true });
let pass = 0;
let fail = 0;
const check = (ok, label) => { if (ok) pass += 1; else fail += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); };
// Same intent as the unit tests' paid-word scan.
const PAID = /€\s?\d|\d\s?€|plus|subscri|abbona|订阅|解锁|unlock|sblocc|stripe|premium|paywall/i;
const browser = await chromium.launch();
async function walk(lang) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await context.addInitScript((language) => {
    localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language, appearance: 'light', soundAlerts: false }));
  }, lang);
  const page = await context.newPage();
  const overlay = page.getByTestId('onboarding-overlay');
  const screen = () => overlay.getAttribute('data-screen', { timeout: 5000 }).catch(() => null);
  const next = async () => { await page.getByTestId('onboarding-continue').click(); await page.waitForTimeout(450); };
  await page.goto(`${url}/`, { waitUntil: 'load' });
  await overlay.waitFor({ timeout: 15000 });
  const visit = async (expected) => {
    const at = await screen();
    const text = await overlay.innerText();
    check(at === expected, `[${lang}] step ${expected} (got ${at})`);
    check(!PAID.test(text), `[${lang}] ${expected}: no paid wording (${text.match(PAID)?.[0] ?? 'ok'})`);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `[${lang}] ${expected}: no horizontal overflow`);
  };
  await visit('hook');
  for (const step of ['how', 'weekly', 'map', 'favorites', ...(lang === 'it' ? [] : ['contact']), 'trust', 'interests']) { await next(); await visit(step); }
  await page.getByRole('checkbox').first().click();
  await next(); await visit('mobility');
  await page.getByRole('checkbox').first().click();
  await next(); await visit('city');
  await page.getByRole('radio').nth(1).click(); // Padova
  await next(); await visit('preview');
  check((await page.getByTestId('preview-see-plans').count()) === 0, `[${lang}] preview has no "See plans"`);
  await page.getByTestId('preview-save').click();
  await page.waitForTimeout(500);
  await visit('account');
  await page.screenshot({ path: `${out}/free-${lang}-account.png` });
  await overlay.getByRole('button', { name: { zh: '稍后再说', en: 'Not now', it: 'Non ora' }[lang] }).click();
  await page.waitForTimeout(1500);
  check((await overlay.count()) === 0, `[${lang}] "Not now" finishes the flow`);
  check((await page.getByTestId('locked-feed').count()) === 0 && (await page.locator('a[href^="/listing/"]').count()) > 0, `[${lang}] lands on the open feed with listing links`);
  check((await page.evaluate(() => JSON.parse(localStorage.getItem('shoumanwu_filter_prefs') ?? '{}').city)) === 'padova', `[${lang}] chosen city applied`);
  await page.screenshot({ path: `${out}/free-${lang}-feed.png` });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(2500);
  check((await overlay.count()) === 0, `[${lang}] reload does not show the flow again`);
  await context.close();
}
for (const lang of ['zh', 'en', 'it']) await walk(lang).catch((e) => check(false, `[${lang}] threw: ${e.message.split('\n')[0]}`));
await browser.close();
console.log(`RESULT free-onboarding: ${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
