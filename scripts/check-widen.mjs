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

const dir = mkdtempSync(join(tmpdir(), "ve-widen-"));
const file = join(dir, "page.html");
writeFileSync(file, html);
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
  console.log(`Widen check passed: ${frames.length} frame(s), drawn ${Math.round(widest)} px wide, no sideways scroll`);
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}