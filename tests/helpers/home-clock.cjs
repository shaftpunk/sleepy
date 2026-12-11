const assert=require('node:assert/strict'),path=require('node:path');

function mockClock(url,body){
  if(url.endsWith('/sleepService.ts'))return body+`
    if(p.has("clock")){
      const variant=p.get("clock");
      const spans=variant==="short"?[[12,8],[22,15],[50,26],[210,185]]:variant==="long"?[[590,30]]:[[157,112],[370,320]];
      if(variant==="missing")spans.length=0;
      sleeps.splice(0,sleeps.length,...spans.map(([a,b],i)=>({...sleeps[0],id:"clock-"+i,baby_id:"baby",starttime:iso(now-a*60000),endtime:iso(now-b*60000),durationminutes:a-b})));
      if(variant==="active")window.__homeActive={...sleeps[0],id:"active",starttime:iso(now-42*60000),endtime:null};
    }`;
  if(url.endsWith('/feedService.ts'))return body+';feeds[0].starttime=iso(now-45*60000);';
  if(url.endsWith('/diaperService.ts'))return body.replace("'2026-11-21T11:00:00Z'","new Date(Date.now()-80*60000).toISOString()");
  if(url.endsWith('/useNextSleepPrediction.ts'))return `
    export function useNextSleepPrediction(sessions,active,now){
      const v=new URLSearchParams(location.search).get('clock');
      if(!sessions.length||['learning','missing','long','short','active'].includes(v))return {status:'insufficient_data',sampleSize:2};
      const likelyStart=now+(v==='prepare'?7:20)*60000;
      return {status:'ready',sampleSize:17,likelyStart,peak:{peakTime:likelyStart},wakeWindow:{anchorEnd:sessions.at(-1).endMs,opensAt:now+(v==='inside'?-10:4)*60000,expiresAt:now+40*60000}};
    }`;
  if(url.endsWith('/dailySleepForecast.ts'))return `
    export const calculateDailySleepForecast=()=>({status:"ready",predictedNaps:location.search.includes("onset")?[]:[{isNext:true,durationMinutes:{typicalMin:45}}]});
    export const calculateUpcomingDayForecast=()=>({status:"not_applicable"}),FORECAST_RULES={};`;
  return body;
}
async function checkClock(page,base,output,errors){
  page.setDefaultTimeout(6000);
  page.on('pageerror',e=>console.error(e.message));
  const sizes=[[390,844],[320,568],[375,667],[393,852],[430,932],[768,1024]];
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    for(const theme of ['dark','light']){
      for(const mode of width===390?['awake','prepare','inside','active','learning','missing','midnight','short','long','onset']:['awake']){
        await page.clock.setFixedTime(new Date(mode==='midnight'?'2026-11-16T23:10:00Z':'2026-11-16T13:00:00Z'));
        await page.goto(base+'/?clock='+mode+'&recent-diaper=wet&theme='+theme+'&lang='+(width===375?'en':'no'));
        const center=page.locator('.dial-center');
        await page.waitForSelector('.dial-center:enabled');
        await page.waitForTimeout(220);
        const name='clock-'+width+'-'+theme+'-'+mode;
        await page.screenshot({path:path.join(output,name+'.png')});
        assert.ok(await page.locator('.dial-face').evaluate(e=>Math.abs(e.getBoundingClientRect().left+e.getBoundingClientRect().width/2-innerWidth/2)<1));
        if(mode==='awake'){
          if(width===390 && theme==='dark')await page.waitForTimeout(6500);
          assert.match(await center.innerText(),/14:20|02:20|2:20/);
          assert.equal(await page.locator('.dial-future').count(),1);
          assert.equal(await page.locator('.dial-target').count(),3);
        }
        if(mode==='active' && width===390 && theme==='dark')await page.waitForTimeout(8100);
        if(mode==='active')assert.match(await center.innerText(),/00:42/);
        if(mode==='onset')assert.equal(await page.locator('.dial-window').count(),1);
        assert.equal(await page.locator('.home-view-switch').count(),0);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name);
        if(width===390 && mode==='awake'){
          await page.emulateMedia({reducedMotion:'reduce'});
          assert.equal(await page.locator('.home-dial').evaluate(el=>el.getAnimations({subtree:true}).length),0);
          await page.emulateMedia({reducedMotion:'no-preference'});
          await page.locator('.dial-target').last().press('Enter');
          await page.getByRole('dialog').getByText(/45 min/).first().waitFor();
          await page.keyboard.press('Escape');
          await page.locator('.dial-target').first().press('Enter');
          await page.locator('[role=dialog]').waitFor();
          await page.keyboard.press('Escape');
          await page.locator('[role=dialog]').waitFor({state:'hidden'});
          await center.click();
          await page.locator('[role=dialog]').waitFor();
          await page.keyboard.press('Escape');
          await page.locator('.home-baby-select select').selectOption('baby-2');
          await page.waitForTimeout(180);
          assert.equal(await page.locator('.dial-target').count(),0);
        }
        if(mode==='short'){
          await page.locator('.dial-target').last().press('Space');
          await page.locator('.care-sheet .secondary-button').first().click();
          await page.locator('.care-sheet .primary-button').click();
          await page.locator('input[type=datetime-local]').first().waitFor();
          await page.keyboard.press('Escape');
        }
        if(mode==='missing'){
          await center.click();
          await page.getByRole('dialog').waitFor();
          await page.keyboard.press('Escape');
        }
      }
    }
  }
  assert.deepEqual(errors,[]);
  console.log('Clock checks passed',output);
}
module.exports={mockClock,checkClock};
