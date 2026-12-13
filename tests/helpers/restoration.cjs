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
    [414, "dark", "no"],
    [768, "light", "en"],
    [1280, "dark", "en"],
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
        fullPage: true,
        path: path.join(out, "full-" + name + "-" + width + ".png"),
      });
      await page.screenshot({
        path: path.join(out, "phase1-after-" + name + "-" + width + ".png"),
      });
    };
    await go("/log", "log-fixture");
    await page.waitForSelector(".log-insights-link");
    await shot("log");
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
    await page.waitForSelector(".week-summary");
    await shot("overview");
    await page.click(".insight-jump");
    await page.waitForSelector(".activity-choice");
    assert.equal(new URL(page.url()).searchParams.get("section"), "planning");
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.view),
      "planning",
    );
    await page.click("[data-view=rhythmTab]");
    await page.waitForSelector(".sleep-insights-days");
    await shot("rhythm");
    await page.getByRole("tab").nth(2).click();
    await page.waitForSelector(".sleep-insights-estimate");
    await shot("data");

    for (const name of ["advanced", "smart", "probability"]) {
      const toggle = page.locator("[data-section=" + name + "] > summary");
      if (name === "probability") await page.click("[data-view=planning]");
      else {
        if (!(await toggle.evaluate((el) => el.parentElement.open)))
          await toggle.click();
        await toggle.evaluate((el) => el.scrollIntoView());
      }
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
        const duration = page.locator(".activity-choice select");
        await duration.selectOption("30");
        await duration.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await shot("outing");
        assert.ok((await page.locator(".activity-choice button").count()) >= 2);
        await page.locator(".sleep-probability-time input").fill("23:45");
        await page
          .locator(".activity-choice [role=status]")
          .filter({ hasText: /midnight|midnatt/ })
          .waitFor();
        await page.locator(".sleep-probability-time input").fill("09:30");
        const nearby = page
          .locator(".activity-choice button[aria-pressed=false]")
          .first();
        if (await nearby.count()) {
          assert.match(await nearby.getAttribute("aria-label"), /30 min/);
          await nearby.focus();
          await page.keyboard.press("Enter");
          assert.equal(
            await page.locator(".sleep-probability-time input").inputValue(),
            await page
              .locator(".activity-choice button[aria-pressed=true]")
              .evaluate((el) => el.firstChild.textContent),
          );
        }
        await page.locator(".sleep-probability-time input").fill("09:30");
        const share = page.locator(".sleep-probability-estimate");
        await page.click(".point-history summary");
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
      if (name === "smart") {
        assert.ok((await page.locator(".insight-row").count()) > 0);
        const records = page.locator(".analysis-tab-content details");
        await records.locator("summary").click();
        await records.getByText(/19:00/).waitFor();
        await records.evaluate((el) => el.scrollIntoView());
        await shot("records");
      }
      if (name === "probability") await page.click("[data-view=patterns]");
      else await toggle.click();
    }
    await page.waitForSelector(".restored-analysis");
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
    await shot("learning");
    if (width === 390 || width === 375) {
      await go(
        "/log/insights",
        "probability-fixture&episode-fixture&section=patterns",
      );
      await page.click(".longer-history > summary");
      await page
        .locator(".longer-history section")
        .getByText(/52.*8.*1/)
        .waitFor();
      await shot("episode");
      await go("/log/insights", "probability-fixture&matched-week");
      await page.waitForSelector(".comparison");
      await shot("comparison");
      await go("/settings/plus", "plus-entitled");
      await page.waitForSelector(".plus-story");
      await shot("plus-active");
      await page.evaluate(() =>
        sessionStorage.setItem("sleepy.review", "free"),
      );
      await go("/", "active&sound=listening");
      await page.click(".sleep-sound-entry button");
      await page.waitForSelector(".home-sound-controls .sound-panel button");
      await page.evaluate(() => sessionStorage.removeItem("sleepy.review"));
      await go("/", "active&sound=listening");
      await page.click(".sleep-sound-entry button");
      await page.waitForSelector(".home-sound-controls .sound-panel");
      await shot("sound");
      await go("/settings/plus", "probability-fixture");
      await page.waitForSelector(".plus-story");
      await shot("plus");
      await go("/settings/account", "probability-fixture");
      const button = page.locator(".settings-account button");
      await button.waitFor();
      await shot("account");
      const [file] = await Promise.all([
        page.waitForEvent("download"),
        button.click(),
      ]);
      const data = JSON.parse(
        require("node:fs").readFileSync(await file.path(), "utf8"),
      );
      assert.ok(
        data.length &&
          data.every((r) => r.starttime && !r.baby_id && !r.created_by_user_id),
      );
      await page.evaluate(() =>
        sessionStorage.setItem("sleepy.review", "free"),
      );
      await go("/", "next-sleep-fixture");
      await page.click(".plan-open");
      await page.waitForSelector(".plan-guide");
      await shot("free");
      for (const tier of ["free", "expired"]) {
        await page.evaluate(
          (t) => sessionStorage.setItem("sleepy.review", t),
          tier,
        );
        await go("/log/insights", "probability-fixture&section=planning");
        await page.waitForSelector(".plan-guide");
        assert.equal(await page.locator(".activity-choice").count(), 0);
        await shot(tier + "-planning");
        await page.click("[data-view=rhythmTab]");
        await page.waitForSelector(".sleep-rhythm");
        assert.equal(await page.locator(".longer-history").count(), 0);
      }
      await page.evaluate(() => sessionStorage.removeItem("sleepy.review"));
    }
  }
  {
    for (const fixture of [
      "empty",
      "single",
      "insights-fixture",
      "next-sleep-fixture&insights-sleeping",
    ]) {
      await page.goto(base + "/log/insights?" + fixture);
      await page.getByRole("tab").nth(2).click();
      if (fixture === "empty") await page.waitForSelector(".restored-empty");
      else {
        await page.click("[data-view=planning]");
        await page.waitForSelector(".sleep-probability-time");
        if (fixture === "single") await page.click(".point-history summary");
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
