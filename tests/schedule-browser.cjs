const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const base='http://127.0.0.1:8769/',assets=process.env.SCHEDULE_TEST_ASSETS||'/tmp/schedule-assets';
const server=spawn('python3',['-u','-m','http.server','8769','--bind','127.0.0.1'],{stdio:['ignore','pipe','ignore']});
(async()=>{
 await once(server.stdout,'data');
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BIN||'/tmp/chromium',args:['--no-sandbox']});
 const output=process.env.SCHEDULE_TEST_OUTPUT||'/tmp/schedule-tests';
 fs.mkdirSync(output,{recursive:true});
 try{
  for(const cfg of [{width:390,height:844,timezoneId:'Asia/Amman'},{width:1280,height:900,timezoneId:'America/Los_Angeles'}]){
   const context=await browser.newContext({viewport:{width:cfg.width,height:cfg.height},timezoneId:cfg.timezoneId,acceptDownloads:true});
   await context.addInitScript(()=>{window.open=(url)=>{window.testGCal=url};Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.testShare=v}})});
   const p=await context.newPage(); const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
   await p.route('**/*',async route=>{
    const u=route.request().url();
    if(u.startsWith(base))return route.continue();
    const file=u.includes('tailwindcss.com')?'tailwind.js':u.includes('jspdf.umd')?'jspdf.js':u.includes('autotable')?'autotable.js':u.includes('xlsx.full')?'xlsx.js':u.includes('confetti.browser')?'confetti.js':null;
    if(file)return route.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(assets,file))});
    if(u.includes('X%20Academy%20Logo.png'))return route.fulfill({contentType:'image/png',headers:{'access-control-allow-origin':'*'},body:fs.readFileSync('X Academy Logo.png')});
    return route.abort();
   });
   await p.goto(base);await p.locator('#traineeName').fill('Test trainee');await p.locator('#groupName').fill('QA');
   await p.locator('#nextBtn').click();await p.locator('#courseName').fill('Power BI Test');await p.locator('#nextBtn').click();
   await p.locator('#startDate').fill('2027-01-02');await p.locator('#startTime').fill('19:00');
   for(let i=0;i<8;i++)await p.locator('button[onclick="adjustVal(\'totalHours\', -1)"]').click();
   await p.locator('label:has(.day-select[value="2"])').click();
   await p.locator('label:has(.day-select[value="6"])').click();
   await p.locator('#includeBreaks').check();
   await p.locator('#nextBtn').click();
   const add=async date=>{await p.locator('#newExcludedDate').fill(date);await p.getByRole('button',{name:'Skip',exact:true}).click()};
   await add('2027-01-05');await add('2027-01-09');await add('2027-01-05');
   assert.equal(await p.locator('#excludedList>div').count(),2);
   await p.getByRole('button',{name:'Remove skipped date 2027-01-09'}).click();
   await p.locator('#newExcludedDate').fill('2027-01-12'); // pending picker must be honored
   await p.locator('#nextBtn').click();await p.locator('#step-5.active').waitFor();
   const expected=['2027-01-02','2027-01-09','2027-01-16','2027-01-19'];
   const dates=async()=>await p.locator('#resultBody tr td:nth-child(2)').allTextContents();
   assert.deepEqual((await dates()).map(s=>s.trim().slice(0,10)),expected);
   assert.equal(await p.locator('#resTotalHours').innerText(),'7');
   // A manual edit onto an excluded date must be rejected.
   await p.locator('#resultBody tr').nth(2).click();await p.locator('#editSessionDate').fill('2027-01-05');await p.getByRole('button',{name:'Save',exact:true}).click();assert.match(await p.locator('#toast').innerText(),/skipped/);
   await p.locator('#editSessionDate').fill('2027-01-17');await p.getByRole('button',{name:'Save',exact:true}).click();
   await p.locator('#editModal').waitFor({state:'hidden'});
   expected[2]='2027-01-17';
   assert.deepEqual((await dates()).map(s=>s.trim().slice(0,10)),expected);
   // All three downloads are generated using the actual browser libraries.
   for(const [name,ext] of [['ICS','ics'],['PDF','pdf'],['Excel','xlsx']]){
    const download=p.waitForEvent('download');await p.getByRole('button',{name,exact:true}).click();
    const d=await download;const dest=path.join(output,cfg.width+'.'+ext);await d.saveAs(dest);assert.ok(fs.statSync(dest).size>100);
    if(ext==='ics'){const ics=fs.readFileSync(dest,'utf8');assert.equal((ics.match(/BEGIN:VEVENT/g)||[]).length,4);assert.match(ics,/DTSTART:20270117T160000Z/);assert.doesNotMatch(ics,/20270105T|20270112T/);assert.match(ics,/DTEND:20270102T181000Z/);}
   }
   // Verify native XLSX bytes round-trip using the actual browser XLSX parser.
   const workbook=fs.readFileSync(path.join(output,cfg.width+'.xlsx')).toString('base64');
   const xlsxDates=await p.evaluate(b64=>{const w=XLSX.read(b64,{type:'base64'});return XLSX.utils.sheet_to_json(w.Sheets.Schedule,{header:1}).slice(7).filter(r=>typeof r[0]==='number').map(r=>r[1])},workbook);
   assert.deepEqual(xlsxDates,expected);
   await p.getByRole('button',{name:'G-Cal (1st)',exact:true}).click();
   assert.equal(new URL(await p.evaluate(()=>window.testGCal)).searchParams.get('dates'),'20270102T160000Z/20270102T181000Z');
   await p.getByRole('button',{name:'Share',exact:true}).click();const share=await p.evaluate(()=>window.testShare);
   await p.goto(share);await p.locator('#step-5.active').waitFor();
   assert.deepEqual((await dates()).map(s=>s.trim().slice(0,10)),expected);
   await p.reload();await p.locator('#step-5.active').waitFor();
   assert.deepEqual((await dates()).map(s=>s.trim().slice(0,10)),expected);
   await p.goto(base);await p.locator('button[title="Load Saved"]').click();await p.locator('#step-5.active').waitFor();
   assert.deepEqual((await dates()).map(s=>s.trim().slice(0,10)),expected);
   assert.deepEqual(errors,[]);
   await p.screenshot({path:path.join(output,cfg.width+'.png'),fullPage:true});
   console.log('PASS schedule entry + edit + real PDF/Excel/ICS + share + reload',cfg.width,cfg.timezoneId,expected);
   await context.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.kill());
