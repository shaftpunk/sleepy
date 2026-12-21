const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
exports.check = async (page, base, output, errors) => {
  page.setDefaultTimeout(7000);
  const engine = process.env.FOX_ENGINE || "webkit", dpr = process.env.FOX_DPR || "3";
  const before = process.env.FOX_BEFORE === "1";
  const dir = path.join(output,"fox", before ? "before" : "after",engine+"-"+dpr);
  fs.mkdirSync(dir,{recursive:true});
  await page.clock.setFixedTime(new Date("2026-11-16T13:00:00Z"));
  const img = page.locator(".dial-fox img:visible");
  const active = async value => {
    await page.locator('.home-dial[data-asleep="'+value+'"] .dial-center:enabled').waitFor();
    await page.waitForFunction(s=>[...document.querySelectorAll(".dial-fox img")].some(e=>getComputedStyle(e).visibility==="visible" && e.naturalHeight===(s?226:320)),value);
    await img.evaluate(e=>e.decode());
  };
  for (const theme of ["dark","light"]) {
    await page.setViewportSize({width:390,height:844});
    const home = base+"/?clock=active&home-actions&home-refinement&lang=en&theme="+theme;
    await page.goto(home);
    await active(true);
    const capture = async label => {
      const b = await img.boundingBox();
      await page.screenshot({path:path.join(dir,theme+"-"+label+".png"),clip:{
        x:Math.floor(b.x+b.width/2-84),y:Math.max(0,Math.floor(b.y-18)),width:168,height:128}});
    };
    await capture("sleeping");
    const action = page.locator(".home-sleep-actions .sleep-action").last();
    await action.click();
    await active(false);
    await capture("wake");
    await page.waitForTimeout(200);
    await capture("awake");
    if (!before) {
      const widths = [320,344,360,370,375,380,384,390,393,400,402,412,414,428,430,440,480,540,600,768,1024];
      const matrix = async state => {
        for (const width of widths) {
          await page.setViewportSize({width,height:width===320?568:width===375?667:844});
          const metrics = await img.evaluate(e=>{
            const box = e.getBoundingClientRect(), style = getComputedStyle(e);
            return {w:box.width,h:box.height,fit:style.objectFit,animation:getComputedStyle(e.parentNode).animationName,
              left:getComputedStyle(e.parentNode,"::before").content,right:getComputedStyle(e.parentNode,"::after").content};
          });
          assert.equal(metrics.fit,"contain");
          assert.equal(metrics.animation,"dial-fox");
          assert.ok(Math.abs(metrics.w/metrics.h-26/19)<0.04);
          for(const side of [metrics.left,metrics.right]) assert.ok(["none","normal"].includes(side));
          await capture(state+"-"+width);
        }
        await page.setViewportSize({width:390,height:844});
      };
      await matrix("awake");
      await page.evaluate(()=>{
        window.framesSeen=[];
        function sample(){
          const images=[...document.querySelectorAll(".dial-fox img")].filter(e=>getComputedStyle(e).visibility==="visible");
          const e=images[0];
          window.framesSeen.push([images.length,e?.complete,e?.naturalHeight, e?.getBoundingClientRect().width]);
          if(window.framesSeen.length<1200)requestAnimationFrame(sample);
        }
        sample();
      });
      for(let n=1;n<=3;n++){
        await action.click();
        await active(true);
        if(await page.locator(".care-backdrop").count()) await page.keyboard.press("Escape");
        await page.locator(".care-backdrop").waitFor({state:"hidden"});
        await capture("start-"+n);
        if(n===1) await matrix("sleeping");
        await action.click();
        await active(false);
        await capture("end-"+n);
        await page.waitForTimeout(70);
        await capture("end-settled-"+n);
      }
      const frames=await page.evaluate(()=>window.framesSeen);
      const invalid=frames.filter(([count,ready,height,w])=>count!==1||!ready||!height||!w);
      assert.equal(invalid.length,0,JSON.stringify(invalid.slice(0,3)));
      console.log("frames",frames.length);
      await page.goto(home);
      await active(true);
      await page.locator(".dial-center").click();
      await page.locator("[role=dialog] .primary-button").click();
      await page.waitForFunction(()=>window.__corrected==="active");
      await active(true);
      await capture("edited");
      await page.evaluate(()=>{window.__homeActive=null;window.dispatchEvent(new Event("fixture-sleep"));});
      await active(false);
      await capture("deleted");
      await page.goto(home.replace("clock=active","clock=awake"));
      await active(false);
      await capture("return");
      await page.emulateMedia({reducedMotion:"reduce"});
      assert.equal(await img.evaluate(e=>getComputedStyle(e.parentNode).animationName),"none");
      await page.emulateMedia({reducedMotion:"no-preference"});
    }
    console.log(theme,await img.evaluate(e=>[e.naturalWidth,e.naturalHeight,getComputedStyle(e.parentNode,"::before").content,getComputedStyle(e.parentNode,"::after").content]));
  }
  assert.deepEqual(errors,[]);
};
