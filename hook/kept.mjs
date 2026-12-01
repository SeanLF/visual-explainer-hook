// kept.mjs <reply file> <page .src.html>: prints "found total", the reply's facts (numbers of 2+ characters, dates and
// versions as one, slash paths, `code` spans; Insight banners left out) that the page text holds verbatim (HISTORY decision 22).
import { readFileSync as rf } from "node:fs";
const [replyF, pageF] = process.argv.slice(2);
const reply = rf(replyF, "utf8").replace(/`★ Insight[^\n]*\n[\s\S]*?\n`─+`/g, ""), bare = reply.replace(/`[^`\n]+`/g, " ");
const DV = /\b\d{4}-\d{2}-\d{2}\b|\b\d+(?:\.\d+){2,}(?:-[A-Za-z][\w.]*)?/g, items = new Set();
for (const m of reply.matchAll(/`([^`\n]+)`/g)) items.add(m[1].trim());
for (const m of bare.matchAll(/(?:~|\.{1,2})?\/?(?:[\w.@-]+\/)+[\w.@-]*/g)) if (m[0].length > 2) items.add(m[0]);
for (const m of bare.matchAll(DV)) items.add(m[0]);
for (const m of bare.replace(DV, " ").matchAll(/\d+(?:[.,:]\d+)*/g)) if (m[0].length > 1) items.add(m[0]);
const ents = { lt: "<", gt: ">", quot: '"', "#39": "'", amp: "&" };
const text = rf(pageF, "utf8").replace(/<ve-bar\b[^>]*value="([^"]*)"[^>]*>/g, " $1 ").replace(/<[^>]*>/g, " ")
  .replace(/&(lt|gt|quot|#39|amp);/g, (_, e) => ents[e]).replace(/\s+/g, " ");
const found = [...items].filter((x) => text.includes(x.replace(/\s+/g, " "))).length;
console.log(found + " " + items.size);
