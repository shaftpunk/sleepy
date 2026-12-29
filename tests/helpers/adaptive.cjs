// node tests/mobile-layout.cjs <playwright path> --clock --adaptive [--bands] [--paid-gate]
// HOME_REPORT optionally captures screenshots and component measurements.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
module.exports = async (page, base, errors) => {
  const output = process.env.HOME_REPORT,
    rows = [];
  if (output) fs.mkdirSync(output, { recursive: true });
  page.on("pageerror", (e) => console.error(e.message));

  for (const [variant, lang, theme, lead, extra = "", hour = "12"] of [
    ["awake", "no", "dark", 41],
    ["active", "en", "light", 40],
    ["prepare", "en", "light", 7, "plus-entitled"],
    ["overdue", "no", "light", -5, "plus-entitled"],
    ["evening", "en", "dark", 35, "plus-entitled", "18"],
    ["short", "no", "light", 12, "recent-diaper=wet"],
    ["missing", "en", "dark", 25, "recent-diaper=dirty"],
    ["sleeping", "no", "dark", 40, "plus-entitled"],
    ["loading", "en", "light", 35],
    ["offline", "no", "dark", 35, "sparse"],
    ["midnight", "en", "light", 35, "plus-entitled", "22"],
  ]) {
    await page.context().setOffline(false);
    await page.clock.setFixedTime(new Date("2026-11-16T" + hour + ":00Z"));
    const clock = variant === "sleeping" ? "active" : variant;
    await page.goto(
      base +
        "/?home-actions&clock=" +
        clock +
        "&theme=" +
        theme +
        "&lang=" +
        lang +
        "&lead=" +
        lead +
        "&spread=86&" +
        variant +
        "&" +
        extra,
    );
    await page.waitForSelector(
      variant === "loading" ? ".dial-center:disabled" : ".dial-center:enabled",
      { timeout: 8000 },
    );
    if (variant === "offline") await page.context().setOffline(true);
    await page.waitForTimeout(350);
    for (const [width, height, top = 0, bottom = 0] of [
      [320, 568],
      [375, 667, 20],
      [375, 812, 44, 34],
      [390, 844, 47, 34],
      [393, 852, 59, 34],
      [402, 874, 62, 34],
      [414, 896, 44, 34],
      [430, 932, 59, 34],
      [440, 956, 62, 34],
      [360, 740],
      [390, 700],
      [390, 844],
      [412, 915, 24, 24],
      [768, 1024],
      [1280, 900],
    ]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(
        ({ top, bottom }) => {
          for (const [key, value] of Object.entries({ top, bottom }))
            document.documentElement.style.setProperty(
              "--safe-" + key,
              value + "px",
            );
        },
        { top, bottom },
      );
      await page.evaluate(() => document.fonts.ready);
      const result = await page.evaluate(() => {
        const root = document.documentElement,
          home = document.querySelector(".clock-home");
        const parts = [
          ...document.querySelectorAll(
            ".app-shell,.clock-home,.clock-home > *,.home-dial > *,.dial-shell,.home-quick-actions > *,.home-recent > *,.home-recent-row,.bottom-nav",
          ),
        ];
        const nav = document
          .querySelector(".bottom-nav")
          .getBoundingClientRect();
        const targets = [
          ...document.querySelectorAll(
            ".clock-home button,.clock-home a,.clock-home select,.bottom-nav a",
          ),
        ]
          .filter(
            (e) =>
              e.getClientRects().length &&
              Math.min(
                e.getBoundingClientRect().height,
                e.getBoundingClientRect().width,
              ) < 43.9,
          )
          .map((e) => e.className);
        return {
          headerTop: home.getBoundingClientRect().top,
          targets,
          navTop: nav.top,
          navBottom: nav.bottom,
          contentBottom: home.getBoundingClientRect().bottom,
          band: !!document.querySelector(".onset-band"),
          y: root.scrollHeight - innerHeight,
          x: root.scrollWidth - innerWidth,
          density: getComputedStyle(home).getPropertyValue("--density"),
          parts: parts.map((e) => [
            e.classList[0],
            Math.round(e.getBoundingClientRect().top),
            Math.round(e.getBoundingClientRect().height),
          ]),
        };
      });
      rows.push({ variant, width, height, top, bottom, ...result });
      if (output && (top || width !== 390 || height === 700))
        await page.screenshot({
          path: output + "/" + variant + width + "-" + height + ".png",
          animations: "disabled",
        });
    }
  }
  // An enlarged root font or an open keyboard should allow document scrolling.
  await page.setViewportSize({ width: 320, height: 390 });
  await page.evaluate(() => (document.documentElement.style.fontSize = "150%"));
  await page.locator(".home-recent").scrollIntoViewIfNeeded();
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  assert.ok(
    await page.evaluate(
      () =>
        scrollY > 0 &&
        document.querySelector(".home-recent").getBoundingClientRect().bottom <=
          document.querySelector(".bottom-nav").getBoundingClientRect().top + 1,
    ),
  );
  if (output) fs.writeFileSync(output + "/data.json", JSON.stringify(rows));
  const failed = rows.filter(
    (r) =>
      r.y ||
      r.x ||
      r.headerTop < r.top ||
      r.navTop + 0.5 < r.contentBottom ||
      r.navBottom > r.height - r.bottom + 0.5 ||
      r.targets.length,
  );
  console.log(
    rows.length,
    "layouts,",
    rows.filter((r) => r.band).length,
    "with bands",
  );
  console.table(
    failed.map(({ variant, width, height, y, x, targets }) => ({
      variant,
      width,
      height,
      y,
      x,
      targets: targets.join(),
    })),
  );
  assert.deepEqual(errors, []);
  assert.equal(failed.length, 0);
};
