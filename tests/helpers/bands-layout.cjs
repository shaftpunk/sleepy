const path = require("node:path"),
  assert = require("node:assert/strict");
exports.mock = (url, body) => {
  if (
    url.pathname.endsWith("/nextSleep.ts") &&
    !url.searchParams.has("original")
  )
    return `
 export * from '/src/analytics/nextSleep.ts?original';
 export function calculateNextSleep(){return {likelyStart:Date.now()+Number(new URLSearchParams(location.search).get('lead'))*60000,confidence:'high'}}`;
  if (url.pathname.endsWith("/useNextSleepPrediction.ts"))
    return body
      .replace(
        "(v==='prepare'?7:20)",
        "Number(new URLSearchParams(location.search).get('lead'))",
      )
      .replace("now+40*60000", "now+110*60000");
  if (url.pathname.endsWith("/sleepService.ts"))
    return body.replace(
      "[[157,112],[370,320]]",
      "[[105,60],[155,112],[245,210],[370,320]]",
    );
  if (url.pathname.endsWith("/evidence.ts"))
    return `
 export function clearEvidenceCache(){}
 export async function evidence(){
 const p=new URLSearchParams(location.search),spread=Number(p.get('spread'))
 return Array.from({length:p.has('sparse')?10:80},(_,i)=>({
 w:150,error:(((i*31)%80)/80-.45)*spread,tod:12,duration:45,nap:true
 }))
 }`;
  if (url.pathname === "/src/lib/supabase.ts")
    return require("./prediction-layout.cjs")
      .mock(body)
      .replace(
        "began:at(22),wake:at(15),onset:at(12),endtime:at(8)",
        "began:at(155),wake:at(112),onset:at(105),endtime:at(60)",
      );
  return body;
};
exports.check = async (page, base, out, errors) => {
  page.on("pageerror", (e) => console.error(e.message));
  page.setDefaultTimeout(6000);
  const demo = process.argv.includes("--demo");
  const sizes = [
    [390, 844],
    [320, 568],
    [375, 667],
    [414, 896],
    [430, 932],
    [768, 1024],
    [1280, 900],
  ];
  for (const theme of demo ? ["dark"] : ["dark", "light"])
    for (const lang of demo ? ["no"] : ["no", "en"]) {
      for (const [name, lead, spread] of [
        ["variable", 46, 110],
        ["stable", 52, 48],
        ["near", 26, 100],
        ["inside", 15, 100],
        ["midnight", 44, 92],
        ["settling", 41, 86],
        ["active", 40, 90],
        ["sparse", 44, 80],
      ]) {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.clock.setFixedTime(
          new Date(
            name === "midnight" ? "2026-11-16T22:38Z" : "2026-11-16T12:00Z",
          ),
        );
        await page.goto(
          base +
            "/?home-actions&clock=" +
            (name === "active" ? "active" : "awake") +
            "&theme=" +
            theme +
            "&lang=" +
            lang +
            "&lead=" +
            lead +
            "&spread=" +
            spread +
            "&" +
            name,
        );
        await page.waitForSelector(".dial-center:enabled");
        if (name === "settling") {
          await page.waitForSelector(".onset-band");
          await page.evaluate(() =>
            Object.defineProperty(navigator, "onLine", { value: false }),
          );
          await page.click(".settling-toggle");
          await page.waitForSelector(".settling-label");
        }
        const band = page.locator(".onset-band");
        if (["active", "sparse"].includes(name)) {
          await page.waitForTimeout(250);
          assert.equal(await band.count(), 0);
        } else await band.waitFor();
        if (demo) {
          await page.waitForTimeout(7100);
          const video = page.video();
          await page.close();
          await video.saveAs(path.join(out, "breathing.webm"));
          return;
        }
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(65);
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth - innerWidth,
            ),
            0,
          );
          if (width === 390 || name === "variable" || width === 320)
            await page.screenshot({
              path: path.join(
                out,
                [name, width, theme, lang].join("-") + ".png",
              ),
            });
        }
        if (name === "variable") {
          await page.setViewportSize({ width: 375, height: 812 });
          await page.locator(".onset-band [role=button]").press("Enter");
          await page.waitForSelector(".onset-details");
          assert.match(
            await page.locator(".onset-details").innerText(),
            lang === "en" ? /Most likely/ : /Mest sannsynlig/,
          );
          await page.screenshot({
            path: path.join(out, "sheet-" + theme + lang + ".png"),
          });
          await page.keyboard.press("Escape");
          await page.emulateMedia({ reducedMotion: "reduce" });
          assert.equal(
            await band.evaluate(
              (el) => el.getAnimations({ subtree: true }).length,
            ),
            0,
          );
          await page.emulateMedia({ reducedMotion: "no-preference" });
          await page.click(".sleep-action");
          await page.waitForSelector(".onset-band", { state: "detached" });
        }
        await page.evaluate(() => localStorage.clear());
        console.log(name, theme, lang);
      }
    }
  assert.deepEqual(errors, []);
};
