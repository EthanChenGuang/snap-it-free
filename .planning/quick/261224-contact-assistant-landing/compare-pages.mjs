// Compares rendered pages of two builds: main (4104 flags off, 4105 paid) against this branch (4102, 4103). Signed out.
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE);
const id = 'f1c70000-0000-4000-8000-000000000001';
const pages = ['/', `/listing/${id}`, '/settings', '/favorites', '/map', '/terms', '/privacy'];
const b = await chromium.launch(); let same = 0, diff = 0;
async function dom(ctx, url) {
  const p = await ctx.newPage(); await p.goto(url, { waitUntil: 'load' }); await p.waitForTimeout(2500);
  const d = await p.evaluate(() => { const x = document.body.cloneNode(true); x.querySelectorAll('script,link,style,template,next-route-announcer,canvas').forEach((n) => n.remove()); return x.innerHTML.replace(/<!--.*?-->/g, '').replace(/ ?hover:(bg-primary-container|opacity-90)/g, '').replace(/_[rR]_\w+_/g, 'ID').replace(/radix-[^"\s]+/g, 'ID').replace(/\/_next\/static\/[^"')\s]+/g, 'ASSET').replace(/127\.0\.0\.1:\d+/g, 'HOST'); });
  await p.close(); return d;
}
for (const [mode, main, head] of [['both-off', 4104, 4102], ['paid', 4105, 4103]])
  await Promise.all(['zh', 'it'].map(async (lang) => {
    const mk = async () => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); await c.addInitScript((l) => { localStorage.setItem('shoumanwu_app_preferences', JSON.stringify({ language: l, appearance: 'light', soundAlerts: false })); }, lang); await c.route(/sbito/, (r) => r.abort()); return c; };
    const [c1, c2] = [await mk(), await mk()];
    for (const path of pages) {
      const [x, y] = await Promise.all([dom(c1, `http://127.0.0.1:${main}${path}`), dom(c2, `http://127.0.0.1:${head}${path}`)]);
      if (x === y) { same++; console.log(`SAME ${mode} ${lang} ${path} ${x.length}`); }
      else { diff++; let i = 0; while (x[i] === y[i]) i++; console.log(`DIFF ${mode} ${lang} ${path}\n  main: ${x.slice(Math.max(0, i - 80), i + 140)}\n  head: ${y.slice(Math.max(0, i - 80), i + 140)}`); }
    }
  }));
console.log(`same ${same} diff ${diff}`); await b.close();
