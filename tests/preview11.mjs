import { build } from "vite";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { history } = require("./helpers/intelligence.cjs");
const { chromium } = require(process.argv[2] || "playwright");
const dir = process.argv[3] || "preview11";
fs.mkdirSync(dir, { recursive: true });
const bundle = await build({
  configFile: false,
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  logLevel: "error",
  build: {
    write: false,
    lib: {
      entry: "tests/helpers/preview11.tsx",
      name: "Fixture",
      formats: ["iife"],
    },
  },
});
const files = bundle[0].output;
const browser = await chromium.launch();
try {
  const p = await browser.newPage({
    timezoneId: "Europe/Oslo",
    viewport: { width: 390, height: 844 },
  });
  const errors = [],
    requests = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.route("**/*", (route) => {
    if (route.request().url() === "https://fixture.invalid/")
      return route.fulfill({
        contentType: "text/html",
        body: '<!DOCTYPE html><meta name="viewport" content="width=device-width"><main style="padding:16px;max-width:100%;box-sizing:border-box"></main>',
      });
    requests.push(route.request().url());
    return route.abort();
  });
  async function load() {
    await p.goto("https://fixture.invalid/");
    for (const f of files)
      if (f.fileName.endsWith(".css"))
        await p.addStyleTag({ content: f.source });
    await p.addScriptTag({ content: files[0].code });
  }
  await load();
  await p.evaluate(async () => {
    const s = { userId: "alice", babyId: "one", householdId: "first" };
    await Promise.all(
      [1, 2].map(() =>
        queue.pending(s, (list) =>
          queue.append(list, { kind: "diaper", type: "wet", at: "synthetic" }),
        ),
      ),
    );
  });
  await load();
  assert.deepEqual(
    await p.evaluate(async () => {
      const s = { userId: "alice", babyId: "one", householdId: "first" };
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open("sleepy-pending-v1");
        req.onsuccess = () => resolve(req.result);
        req.onerror = reject;
      });
      const [record] = await new Promise((resolve, reject) => {
        const req = db.transaction("pending").objectStore("pending").getAll();
        req.onsuccess = () => resolve(req.result);
        req.onerror = reject;
      });
      db.close();
      if (
        record.key.extractable ||
        record.key.algorithm.name !== "AES-GCM" ||
        new TextDecoder().decode(record.bytes).includes("synthetic")
      )
        throw Error("Draft storage");
      const lengths = [];
      for (const item of [
        s,
        { ...s, userId: "bob" },
        { ...s, babyId: "two" },
        { ...s, householdId: "second" },
      ])
        lengths.push((await queue.pending(item)).length);
      await queue.clearPending("alice", () => false).catch(() => {});
      if ((await queue.pending(s)).length !== 2)
        throw Error("Cancellation lost pending edits");
      await queue.clearPending("alice", () => true);
      return [...lengths, (await queue.pending(s)).length];
    }),
    [2, 0, 0, 0, 0],
  );
  await p.evaluate((f) => {
    settings("en", "light", "default");
    start(f);
  }, history());
  await p.locator("summary").nth(1).click();
  await p.locator("select").first().selectOption("move");
  await p.locator("input").press("ArrowRight");
  await p.screenshot({ path: dir + "/move.png", fullPage: true });
  await p.locator("select").first().selectOption("duration");
  await p.locator("input").press("ArrowLeft");
  for (const i of [0, 2, 3]) await p.locator("summary").nth(i).click();
  await p.waitForFunction(() => document.body.innerText.includes("n ="));
  let checked = 0;
  for (const width of [320, 375, 390, 430]) {
    await p.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    for (const lang of [
      "en",
      "no",
      "sv",
      "da",
      "fi",
      "de",
      "pl",
      "it",
      "fr",
      "es",
    ])
      for (const skin of ["default", "alive", "outrun"])
        for (const mode of ["light", "dark"]) {
          const bad = await p.evaluate(
            async ([lang, skin, mode]) => {
              settings(lang, mode, skin);
              await new Promise((r) =>
                requestAnimationFrame(() => requestAnimationFrame(r)),
              );
              return (
                document.documentElement.scrollWidth > innerWidth ||
                [...document.querySelectorAll(".si,select,input,summary")].some(
                  (el) =>
                    el.getBoundingClientRect().right > innerWidth + 1 ||
                    (el.matches("input,select") &&
                      !el.labels?.length &&
                      !el.getAttribute("aria-label")),
                )
              );
            },
            [lang, skin, mode],
          );
          assert.equal(bad, false, [width, lang, skin, mode].join("/"));
          checked++;
          if (
            ((lang === "no" && width === 390) ||
              (lang === "de" && width === 320) ||
              (lang === "en" && width === 375)) &&
            skin === "default"
          )
            await p.screenshot({
              path: dir + "/" + lang + "-" + mode + ".png",
              fullPage: true,
            });
        }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log(
    "Verified",
    checked,
    "fixture layouts, labelled inputs, zero network, offline scope isolation and reload",
  );
} finally {
  await browser.close();
}
