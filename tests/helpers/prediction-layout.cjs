const assert = require("node:assert/strict"),
  path = require("node:path");
exports.mock = (body) =>
  body.replace(
    "from(table){",
    `
 rpc(name){if(name==='recent_short_wakes')return {data:null,error:{code:'PGRST202'},eq(){return this},limit(){return this}};return {abortSignal:async()=>({data:{homes:['Home A'],rows:Array.from({length:Number(new URLSearchParams(location.search).get('n'))},(_,i)=>({
 h:'Home A',b:'Baby A',day:'2026-11-'+String(1+i%28).padStart(2,'0'),today:'2026-11-28',event:String(i),cp:0,status:'resolved',reason:'warmup',p:i%25-9,r:i%19-6,hasp:true,hasr:true,prod:'A',model:'F',duration:42,nap:1,stops:0,success:10,lead:-12,span:10,active:10,hour:14,gap:90
 }))}})}},
 from(table){if(table==='short_wakes'){const at=m=>new Date(Date.now()-m*60000).toISOString();const rows=[{baby_id:'baby',sleep_id:'clock-0',previous_id:'clock-1',began:at(22),wake:at(15),onset:at(12),endtime:at(8),continued:true}];const q={select(){return q},eq(){return q},gte(){return q},limit(){return q},then(resolve){return Promise.resolve({data:rows,error:null}).then(resolve)}};return q}
 `,
  );
exports.check = async (page, base, out, errors) => {
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => console.log(e.message));
  await page.clock.setFixedTime(new Date("2026-11-20T12:00Z"));
  async function shot(name) {
    await page.waitForTimeout(120);
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
      0,
      name,
    );
    await page.screenshot({
      path: path.join(out, name + ".png"),
      fullPage: true,
    });
  }
  for (const theme of ["light", "dark"]) {
    for (const width of [390, 768, 1280, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      for (const n of [0, 3, 112]) {
        await page.goto(base + "/admin/predictions?theme=" + theme + "&n=" + n);
        await page
          .getByText(
            n ? "Aggregate comparison" : "No prediction observations available",
          )
          .waitFor();
        assert.equal(await page.getByText("Baby A").count(), 0);
        assert.equal(await page.getByText("Home A").count(), 0);
        await shot("admin-" + width + theme + n);
        assert.equal(
          await page.getByText(/Mean absolute error/).count(),
          n >= 10 ? 1 : 0,
        );
      }
    }
    for (const width of [320, 375, 390, 414, 430])
      for (const lang of ["no", "en"]) {
        const suffix = width + theme + lang,
          params = "?clock=short&theme=" + theme + "&lang=" + lang;
        await page.setViewportSize({
          width,
          height: width === 320 ? 568 : 844,
        });
        await page.goto(base + "/log" + params);
        await page.locator(".log-timeline summary").first().click();
        await shot("history-" + suffix);
        await page.evaluate(() => localStorage.clear());
        await page.goto(base + "/" + params);
        await page.waitForSelector(".settling-toggle");
        await page.evaluate(() =>
          Object.defineProperty(navigator, "onLine", { value: false }),
        );
        if (width === 390) {
          await page.goto(base + "/" + params + "&home-actions");
          await page.click(".sleep-action");
          await page.waitForSelector(".care-sheet");
          await page.evaluate(() =>
            Object.defineProperty(navigator, "onLine", { value: false }),
          );
          await page.click(".care-sheet .primary-button");
          assert.equal(
            await page.evaluate(
              () =>
                Object.keys(localStorage).filter((k) => k.startsWith("break:"))
                  .length,
            ),
            1,
          );
          await page.evaluate(() => localStorage.clear());
          await page.goto(base + "/" + params);
          await page.waitForSelector(".settling-toggle");
          await page.evaluate(() =>
            Object.defineProperty(navigator, "onLine", { value: false }),
          );
        }
        await page.click(".settling-toggle");
        await shot("settling-" + suffix);
        await page.click(".sleep-action");
        await page.waitForSelector(".care-sheet");
        await shot("prompt-" + suffix);
        await page.keyboard.press("Escape");
        await page.waitForSelector(".care-sheet", { state: "hidden" });
        assert.equal(
          await page.evaluate(() =>
            Object.keys(localStorage).some((k) => k.startsWith("break:")),
          ),
          false,
        );
      }
  }
  assert.deepEqual(errors, []);
};
