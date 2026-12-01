// Run with Playwright installed: node tests/browser.cjs
const { chromium } = require('playwright');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
 const root = path.resolve(__dirname, '..');
 const server = http.createServer((req,res) => {
  const file = path.join(root, decodeURIComponent(req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0]));
  try {res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html');res.end(fs.readFileSync(file));} catch {res.statusCode=404;res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true, ...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})}).catch(error => { server.close(); throw error; });
 try {
  const page=await browser.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://fonts.**',route=>route.abort());
  const base=`http://127.0.0.1:${server.address().port}`;
  await page.goto(base);
  for(const [id,value] of Object.entries({title:'Test lunch',startDate:'2027-12-05',startTime:'12:00',endDate:'2027-12-05',endTime:'11:00',cc:'673',hostPhone:'7123456',addName:'Guest',addPhone:'7123456'})) await page.locator('#'+id).fill(value);
  await page.locator('#addBtn').click();
  assert.equal(await page.locator('#sendNext').isDisabled(),true);
  assert.match(await page.locator('#validationErrors').innerText(),/End must be after/);
  await page.locator('#endTime').fill('14:00');
  assert.equal(await page.locator('#sendNext').isDisabled(),false);
  await page.evaluate(()=>{ window.open=()=>null; });
  await page.locator('#sendNext').click();
  assert.match(await page.locator('#guestRows').innerText(),/Opened — unconfirmed/);
  await page.getByRole('button',{name:'Mark sent',exact:true}).click();
  assert.match(await page.locator('#progress').innerText(),/1 of 1 valid guests confirmed sent/);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.match(await page.locator('#guestRows').innerText(),/Not started/);
  await page.evaluate(()=>{window.matchMedia=()=>({matches:true});Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{throw new DOMException('cancelled','AbortError')}}); addAttachment(new File(['test'],'agenda.txt',{type:'text/plain'}),false);});
  await page.locator('#sendNext').click();
  assert.match(await page.locator('#guestRows').innerText(),/Not started/);
  await page.evaluate(()=>{Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{}})});
  await page.locator('#sendNext').click();
  assert.match(await page.locator('#guestRows').innerText(),/Shared — unconfirmed/);
  await page.reload();
  assert.match(await page.locator('#guestRows').innerText(),/Shared — unconfirmed/);
  await page.evaluate(()=>{const d=JSON.parse(localStorage.getItem('wa-invites-v1')); delete d.guests[0].status;d.guests[0].sent=true;localStorage.setItem('wa-invites-v1',JSON.stringify(d));});
  await page.reload();
  assert.match(await page.locator('#guestRows').innerText(),/Opened — unconfirmed/);
  const malformed=await page.evaluate(()=>encodeEvent({t:'Title only'}));
  await page.goto(base+'/invite.html#e='+malformed);
  assert.equal(await page.locator('#error').isVisible(),true);
  assert.deepEqual(errors,[]);
  console.log('Browser checks passed: validation, numbers, opened/shared/sent/undo, cancellation, persistence, migration, malformed guest link.');
 } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
