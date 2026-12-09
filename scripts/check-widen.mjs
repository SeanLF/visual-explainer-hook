import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { renderPage } from "../plugins/visual-explainer/kit/render.mjs";

// kit/kit.js `widen`: a full-column .frame wider than its column takes the free room beside it, so a 5-box <ve-flow> (1053 px)
// no longer scrolls sideways at 1280 px. Proved off once by deleting the `widen()` call from kit.js: this check failed.
const page = (body) => `<!doctype html><html lang="en"><head><title>t</title><link rel="stylesheet" href="kit.css" data-ve-kit></head><body><main>\n${body}\n</main></body></html>`;
const nodes = Array.from({ length: 5 }, (_, i) => `<ve-node id="n${i + 1}" at="${i + 1} 1">Box ${i + 1}</ve-node>`).join("");
const { errors, html } = renderPage(page(`<figure><ve-flow label="Run">${nodes}</ve-flow></figure>`));
assert.deepEqual(errors, []);
// two wide drawings side by side in a grid inside one full-column figure: each stays in its cell (scrolls) instead of widening over the other
const grid = renderPage(page(`<style>.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }</style><figure><div class="two"><div><ve-flow label="A">${nodes}</ve-flow></div><div><ve-flow label="B">${nodes}</ve-flow></div></div></figure>`)).html;

const dir = mkdtempSync(join(tmpdir(), "ve-widen-"));
const file = join(dir, "page.html");
writeFileSync(file, html);
const gridFile = join(dir, "grid.html");
writeFileSync(gridFile, grid);
const badnav = renderPage(page(`<nav class="ve-toc"><div><a href="#missing-sec">Go</a></div><span class="pos"></span></nav><figure><ve-flow label="Run">${nodes}</ve-flow></figure>`)).html;
const badnavFile = join(dir, "badnav.html");
writeFileSync(badnavFile, badnav);
const browser = await chromium.launch();
try {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await tab.goto(pathToFileURL(file).href, { waitUntil: "load" });
  const { frames, sideways, widest } = await tab.evaluate(() => ({
    frames: [...document.querySelectorAll("main .frame")].map((f) => [f.scrollWidth, f.clientWidth]),
    sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    widest: Math.max(...[...document.querySelectorAll("main .frame")].map((f) => f.querySelector("svg")?.getBoundingClientRect().width ?? 0)),
  }));
  assert.ok(frames.length > 0, "no main .frame on the page");
  for (const [scroll, client] of frames) assert.ok(scroll <= client, `frame scrolls sideways: ${scroll} > ${client}`);
  assert.ok(sideways <= 0, `document scrolls sideways by ${sideways} px`);
  await tab.goto(pathToFileURL(gridFile).href, { waitUntil: "load" });
  const [a, b] = await tab.evaluate(() => [...document.querySelectorAll("main .frame")].map((f) => { const r = f.getBoundingClientRect(); return [r.left, r.right]; }));
  assert.ok(a[1] <= b[0], `frames in grid cells overlap: ${a[1]} > ${b[0]}`);
  // a nav link to a missing section is reported as a console error and that nav is skipped, so the rest of kit.js (widen, ready) still runs
  const errors = [];
  tab.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await tab.goto(pathToFileURL(badnavFile).href, { waitUntil: "load" });
  assert.equal(await tab.evaluate(() => document.documentElement.dataset.veKit), "ready", "kit.js died on a bad nav link");
  assert.ok(errors.some((e) => e.includes("the section nav links to #missing-sec")), "the bad nav link was not reported as an error");
  for (const [scroll, client] of await tab.evaluate(() => [...document.querySelectorAll("main .frame")].map((f) => [f.scrollWidth, f.clientWidth])))
    assert.ok(scroll <= client, `frame scrolls sideways after a bad nav link: ${scroll} > ${client}`);
  console.log(`Widen check passed: ${frames.length} frame(s), drawn ${Math.round(widest)} px wide, no sideways scroll`);
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}