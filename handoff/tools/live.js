const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:390,height:844},locale:'zh-CN'});const p=await c.newPage();const errs=[],bad=[];p.on('pageerror',e=>errs.push(e.message.slice(0,200)));p.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url().split('?')[0])});
await p.goto('https://zero.laoxiang.app/',{timeout:30000});await p.waitForTimeout(6000);
console.log('imgs',await p.evaluate(()=>[...document.images].filter(i=>i.naturalWidth>50).length));console.log((await p.innerText('body')).slice(0,300).replace(/\n+/g,' | '));
await p.screenshot({path:'live-home.png'});
await p.goto('https://zero.laoxiang.app/privacy',{timeout:30000});await p.waitForTimeout(1500);const t=await p.innerText('body');console.log('gemini in privacy',/Gemini/.test(t),(t.match(/最后更新[^\n]*|Last updated[^\n]*|Ultimo[^\n]*/)||[])[0]);
console.log('errors',errs,'bad',bad.slice(0,8));await b.close()})().catch(e=>{console.log('FAIL',e.message);process.exit(1)})
