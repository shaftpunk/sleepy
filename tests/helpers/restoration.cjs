const assert = require("node:assert/strict"),
  path = require("node:path");
exports.check = async (page, base, out, errors) => {
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => console.error(e.message));
  await page.clock.setFixedTime(new Date("2026-11-23T08:00Z"));
  for (const [width, theme, lang] of [
    [390, "dark", "en"],
    [375, "light", "no"],
    [320, "dark", "no"],
    [430, "light", "en"],
  ]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    const go = (route, q) =>
      page.goto(base + route + "?lang=" + lang + "&theme=" + theme + "&" + q);
    const shot = async (name) => {
      await page.waitForTimeout(200);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
        0,
        name,
      );
      await page.screenshot({
        path: path.join(out, "phase1-after-" + name + "-" + width + ".png"),
      });
    };
    await go("/", "next-sleep-fixture");
    await page.waitForSelector(".dial-center strong");
    await shot("clock");
    {
      await page.click(".plan-open");
      await page.waitForSelector(".sleep-planner");
      await page.waitForSelector("[data-planner-event=next]");
      await shot("plan");
    }
    await go("/log/insights", "probability-fixture");
    await page.waitForSelector(".sleep-insights-weeks");
    await page.getByRole("tab").nth(1).click();
    await page.waitForSelector(".sleep-insights-estimate");
    await shot("data");

    for (const name of ["advanced", "smart", "probability"]) {
      const toggle = page.locator("[data-section=" + name + "] > summary");
      await toggle.click();
      await toggle.evaluate((el) => el.scrollIntoView());
      if (name === "probability")
        await page.locator(".sleep-probability-time input").fill("09:30");
      await shot(name);
      if (name === "advanced") {
        const sub = page.locator(".analysis-body > details");
        for (const block of await sub.all()) {
          await block.locator("summary").click();
          await block.evaluate((el) => el.scrollIntoView());
          assert.equal(
            await page.evaluate(
              () => document.documentElement.scrollWidth - innerWidth,
            ),
            0,
          );
        }
      }
      if (name === "probability") {
        const share = page.locator(".sleep-probability-estimate");
        await share.waitFor();
        const recorded = await share.innerText();
        await page.locator(".sleep-probability-time input").fill("12:00");
        await page.waitForFunction(
          (value) =>
            document.querySelector(".sleep-probability-estimate")
              ?.textContent !== value,
          recorded,
        );
        assert.notEqual(await share.innerText(), recorded);
      }
      if (name === "smart")
        assert.ok((await page.locator(".insight-row").count()) > 0);
      await toggle.click();
    }
    await page.evaluate(() => {
      window.__waveRows = [];
      window.dispatchEvent(new Event("fixture-sleep"));
    });
    await page.waitForSelector(".restored-empty");
    await page.evaluate(() => {
      window.__waveRows = undefined;
      window.dispatchEvent(new Event("fixture-sleep"));
    });
    await page.waitForSelector(".restored-analysis");
    await page.locator(".sleep-insights-header select").selectOption("baby-2");
    await page.waitForSelector(".restored-empty");
  }
  {
    for (const fixture of [
      "empty",
      "single",
      "insights-fixture",
      "next-sleep-fixture&insights-sleeping",
    ]) {
      await page.goto(base + "/log/insights?" + fixture);
      await page.getByRole("tab").nth(1).click();
      if (fixture === "empty") await page.waitForSelector(".restored-empty");
      else {
        await page.click("[data-section=probability] summary");
        await page.waitForSelector(".sleep-probability-time");
        if (fixture === "single")
          assert.equal(
            await page.locator(".sleep-probability-estimate").count(),
            0,
          );
      }
      await page.goto(base + "/?" + fixture);
      await page.click(".plan-open");
      await page.waitForSelector(".sleep-planner");
      if (fixture.includes("sleeping")) {
        await page.waitForSelector("[data-planner-event=active]");
        assert.equal(
          await page.locator("[data-planner-event=next]").count(),
          0,
        );
      }
    }
    await page.clock.setFixedTime(new Date("2026-11-23T23:01:00Z"));
    await page.goto(base + "/?next-sleep-fixture");
    await page.click(".plan-open");
    await page.waitForSelector(".sleep-planner[data-planner-night=true]");
  }
  assert.deepEqual(errors, []);
};
