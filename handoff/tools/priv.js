const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const c=await b.newContext({locale:'zh-CN',viewport:{width:390,height:844},deviceScaleFactor:2});const p=await c.newPage();const e=[],h=new Set();p.on('pageerror',x=>e.push(x.message));p.on('request',r=>h.add(new URL(r.url()).host));p.on('response',r=>{if(r.status()>=500)e.push(r.status()+' '+r.url())});
await p.goto('https://zero.laoxiang.app/');await p.waitForTimeout(4000);await p.screenshot({path:'priv-home.png'});
await p.goto('https://zero.laoxiang.app/settings');await p.waitForTimeout(4000);const t=await p.locator('body').innerText();
for(const s of ['chevron_right','dark_mode','arrow_back'])console.log('icon as text',s,t.includes(s));
console.log(await p.$$eval('a[href^="mailto:"],a[href="/privacy"],a[href="/terms"]',a=>a.map(x=>x.getAttribute('href')+' '+x.innerText.replace(/\n/g,' '))));
await p.screenshot({path:'priv-set.png',fullPage:true});console.log('hosts',[...h].join(' '));console.log('errors',e);await b.close()})()
