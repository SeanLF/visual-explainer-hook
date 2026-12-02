// page.mjs <page.md> <out.src.html>: lay out an explainer's Markdown page as a kit page. The model writes content
// (headline, lead, sections, fenced flow / compare / bars blocks); every position and size is decided here or in the kit.
import { readFileSync, writeFileSync } from "node:fs";
import { cells } from "../plugins/visual-explainer/kit/flow.mjs";
import { parseHtml, find } from "../plugins/visual-explainer/kit/html.mjs";
const css = readFileSync(new URL("page.css", import.meta.url), "utf8"), themes = [...css.matchAll(/data-theme="([\w-]+)"/g)].map((m) => m[1]);

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// code spans are held out (as \0n\0) while bold and links are matched, so a ** inside one (a glob) never pairs with one outside
// a ✗/✓ glued to Hangul (✗는) gets a word joiner, so a line never breaks between them
const inline = (s) => { const code = []; return esc(s).replace(/([✗✓])(?=[가-힣])/g, "$1\u2060").replace(/`([^`]+)`/g, (_, c) => "\0" + code.push(c) + "\0").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  .replace(/\[([^\]]+)\]\(((?!\s*(?:javascript|data):)[^)\s]+)\)/gi, '<a href="$2">$1</a>').replace(/\0(\d+)\0/g, (_, i) => "<code>" + code[i - 1] + "</code>"); };
const plain = (s) => s.replace(/[`*]/g, "");
// trailing [key] [new] [gone] tags of a line
const tagged = (line) => { const t = new Set(); let m; while ((m = line.match(/\s*\[(key|new|gone)\]\s*$/i))) { t.add(m[1].toLowerCase()); line = line.slice(0, m.index); } return [line.trim(), t]; };
export const problems = [];
// a status word becomes a chip (word lists: council drafter-42)
const STATUS = [[/^(✓|✅|완료|유지|통과|성공|done|ok|pass(ed)?|yes)$/i, "ok"], [/^(보류|대기|미결|부분|진행 중|pending|partial|wip)$/i, "warn"], [/^(✗|❌|실패|위험|미검수|fail(ed)?|no)$/i, "risk"]];
const status = (s) => STATUS.find(([r]) => r.test(plain(s).trim()))?.[1];
const chip = (s, st) => "<span class=\"chip " + st + "\">" + inline(s) + "</span>";

let figs = 0;
function flow(lines, caption, hue = 0) {
  const nodes = [], edges = [], byName = new Map(), bands = []; let lane = 0, prev = null;
  const node = (name) => { const k = lane + "\0" + name; if (!byName.has(k)) { const n = { id: "n" + (nodes.length + 1), name, lane, sub: "", tags: new Set(), i: nodes.length }; nodes.push(n); byName.set(k, n); } return byName.get(k); };
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    // [lane] or [a band name] alone on a line starts a band; a name becomes the band's label
    const bm = l.match(/^\[([^\]]+)\]$/);
    if (bm && !/^(key|new|gone)$/i.test(bm[1])) { if (nodes.some((n) => n.lane === lane)) lane++; const bl = plain(bm[1].replace(/^(band|lane)\b\s*/i, "")); if (bl) bands[lane] = bl; prev = null; continue; }   // "[band 출처]" is labelled 출처, "[band]" like "[lane]" has none
    // a box is its name, with an optional " | sub line", on a box line or at either end of an arrow
    const back = (s) => s.replace(/\u0001/g, "->").replace(/ \u0002 /g, " | ").replace(/ \u0003 /g, " : ");
    const box = (p) => { const [name, sub] = p.split(/\s+\|\s+/); const n = node(plain(back(name.trim()))); if (sub) n.sub = plain(back(sub.trim())); return n; };
    // the label starts at the first " : " after the arrows, so a label may itself hold "->"
    // inside a `code` span, "->", " | " and " : " are text, not syntax
    let [text, t] = tagged(l.replace(/`[^`]*`/g, (m) => m.replace(/->/g, "\u0001").replace(/ \| /g, " \u0002 ").replace(/ : /g, " \u0003 ")));
    // a line that starts with "->" goes on from the last box of the line before
    if (/^->/.test(text) && prev) text = prev.name + " " + text;
    const ci = text.indexOf(" : "), head = ci > 0 && /->/.test(text.slice(0, ci)) ? text.slice(0, ci) : text, parts = head.split(/\s+->\s+|->/);
    if (parts.length > 1) {
      let label = head === text ? "" : text.slice(ci + 3).trim();
      const lm = head === text && parts.at(-1).match(/^(.*?)\s*:\s+(.+)$/);
      if (lm) { parts[parts.length - 1] = lm[1]; label = lm[2]; }
      if (parts.some((p) => !p)) { problems.push("flow line: " + l); continue; }
      for (let i = 0; i + 1 < parts.length; i++) edges.push({ a: box(parts[i]), b: (prev = box(parts[i + 1])), label: i + 2 === parts.length ? plain(back(label)) : "", tags: t });
    } else { const n = (prev = box(text)); t.forEach((x) => n.tags.add(x)); }
  }
  if (!nodes.length) return null;
  // arrows between the same two boxes, the same way and with the same tags, become one arrow whose label lines stack
  for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; ) {
    const p = edges[i], q = edges[j];
    if (p.a === q.a && p.b === q.b && [...p.tags].sort().join() === [...q.tags].sort().join()) { p.label = [p.label, q.label].filter(Boolean).join("\n"); edges.splice(j, 1); } else j++;
  }
  // column = longest path from a start; an arrow that closes a cycle (a loop back) does not push its end right.
  // Loops are found by a depth-first walk from the boxes nothing leads to, in written order.
  const outs = new Map(nodes.map((n) => [n, edges.filter((e) => e.a === n && e.b !== n)])), seen = new Map(), back = new Set();
  const walk = (n) => { seen.set(n, 1); for (const e of outs.get(n)) { if (seen.get(e.b) === 1) back.add(e); else if (!seen.has(e.b)) walk(e.b); } seen.set(n, 2); };
  for (const n of [...nodes.filter((n) => !edges.some((e) => e.b === n && e.a !== n)), ...nodes]) if (!seen.has(n)) walk(n);
  const rank = new Map(nodes.map((n) => [n, 0])), fwd = edges.filter((e) => e.a !== e.b && !back.has(e));
  for (let k = 0; k < nodes.length; k++) for (const e of fwd) rank.set(e.b, Math.max(rank.get(e.b), rank.get(e.a) + 1));
  // row: a box sits in the row of the box that leads to it, else the top of its lane; a taken cell pushes it down.
  // Boxes are placed column by column, so the box that leads to one already has its row.
  // Arrows that do not connect (separate chains) take their own rows, one block after another, so no chain sits in another's way.
  const root = new Map(nodes.map((n) => [n, n])), find = (n) => (root.get(n) === n ? n : find(root.get(n)));
  for (const e of edges) root.set(find(e.a), find(e.b));
  const groups = [];
  for (const n of nodes) { let g = groups.find((x) => x.lane === n.lane && x.root === find(n)); if (!g) groups.push((g = { lane: n.lane, root: find(n), ns: [] })); g.ns.push(n); }
  groups.sort((p, q) => p.lane - q.lane);
  // each group (a band, or a chain that does not connect) gets the next hue after its section's; page.css colours by the ref's end
  const fig = ++figs, gi = new Map(groups.flatMap((g, i) => g.ns.map((n) => [n, i]))), ref = (n) => " data-ref=\"f" + fig + "-h" + (hue + (groups.length > 1 ? gi.get(n) : rank.get(n) + row.get(n) - 1)) % 6 + "\"";   // one group: hue by place, so a hub and its leaves differ
  const row = new Map(), taken = new Set(); let top = 1;
  for (const g of groups) {
    let bottom = top;
    for (const n of g.ns.sort((p, q) => rank.get(p) - rank.get(q))) {
      const from = fwd.find((e) => e.b === n && row.has(e.a)); let r = from ? row.get(from.a) : top;
      while (taken.has(rank.get(n) + "," + r)) r++;
      row.set(n, r); taken.add(rank.get(n) + "," + r); bottom = Math.max(bottom, r);
    }
    top = bottom + 1;
  }
  // a chain too wide for the page column (984 px; labels may shrink to 12/14) runs top-down; the box width is the kit's
  // (140-220 units from the widest text, a title in up to two lines), the gap at least 124 units
  const w = Math.min(220, Math.max(140, 16 + Math.max(...nodes.map((n) => Math.max(cells(n.name) * 124 / 28 + 8, cells(n.sub) * 8.72 / 2)))));
  // boxes with no arrows at all (a list drawn as boxes) fill rows as wide as the page, not one box per row
  if (!edges.length) { const per = Math.max(1, Math.floor((984 * 14 / 12 - 32 + 124) / (w + 124))); let top = 1;
    for (let ln = 0; ln <= lane; ln++) { const ns = nodes.filter((n) => n.lane === ln); ns.forEach((n, i) => { rank.set(n, i % per); row.set(n, top + Math.floor(i / per)); }); top += Math.ceil(ns.length / per); } }
  const cols = Math.max(...rank.values()) + 1;
  const lineW = (s) => Math.max(...s.split("\n").map((x) => (cells(x) * 8.72 > 200 ? cells(x) * 4.36 + 8 : cells(x) * 8.72)));
  // a label of more than two lines (stacked arrows) has no room above a row, so its flow runs top-down, where the row gap grows
  const nLines = (s) => (s ? s.split("\n").reduce((k, x) => k + (cells(x) * 8.72 > 200 ? 2 : 1), 0) : 0);
  const gx = Math.max(124, ...edges.map((e) => lineW(e.label) + 16)), down = cols > 1 && (cols * w + (cols - 1) * gx + 32 > 984 * 14 / 12 || edges.some((e) => nLines(e.label) > 2));
  // one plain chain too wide for a row wraps into rows of the boxes that fit, snaking (left to right, then right to left),
  // so the page shows it in a few short rows, each turn one straight vertical arrow, instead of a tall top-down column
  const per = Math.max(1, Math.floor((984 * 14 / 12 - 32 + gx) / (w + gx)));
  const chain = lane === 0 && fwd.length === edges.length && edges.length === nodes.length - 1 && new Set(rank.values()).size === nodes.length
    && nodes.every((n) => edges.filter((e) => e.a === n).length <= 1 && edges.filter((e) => e.b === n).length <= 1);
  const snake = down && chain && per >= 2 && cols > per && !edges.some((e) => nLines(e.label) > 2);
  if (snake) for (const n of nodes) { const i = rank.get(n), r = Math.floor(i / per); rank.set(n, r % 2 ? per - 1 - (i % per) : i % per); row.set(n, r + 1); }
  const at = (n) => (down && !snake ? [row.get(n), rank.get(n) + 1] : [rank.get(n) + 1, row.get(n)]).join(" ");
  const flag = (t, key) => [...t].map((x) => " " + (x === "key" ? key : x)).join("");
  return "<ve-flow label=\"" + esc(plain(caption)) + "\">\n" +
    [...Array(lane + 1).keys()].map((ln) => { const ns = nodes.filter((n) => n.lane === ln).map((n) => "  <ve-node id=\"" + n.id + "\" at=\"" + at(n) + "\"" + (n.sub ? " sub=\"" + esc(n.sub) + "\"" : "") + ref(n) + flag(n.tags, "key") + ">" + esc(n.name) + "</ve-node>\n").join("");
      return bands[ln] ? "<ve-region id=\"b" + ln + "\" label=\"" + esc(bands[ln]) + "\">\n" + ns + "</ve-region>\n" : ns; }).join("") +
    edges.filter((e) => e.a !== e.b).map((e) => "  <ve-edge from=\"" + e.a.id + "\" to=\"" + e.b.id + "\"" + ref(e.a) + (e.label ? " label=\"" + esc(e.label).replace(/\n/g, "&#10;") + "\"" : "") + flag(e.tags, "hot") + "/>\n").join("") + "</ve-flow>";
}

function compare(lines) {
  const cols = [];
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    const item = l.match(/^[-*]\s+(.*)$/);
    if (item) { if (!cols.length) cols.push({ title: "", tags: new Set(), items: [] }); cols.at(-1).items.push(item[1]); }
    else { const [title, tags] = tagged(l); cols.push({ title, tags, items: [] }); }
  }
  if (cols.length < 2) return null;
  return "<div class=\"cases\">" + cols.map((c) => "<div class=\"case" + (c.tags.has("key") || c.tags.has("new") ? " is-lit" : "") + "\"" + (c.tags.has("gone") || /^(before|old|이전|예전|기존)/i.test(c.title) ? " data-st=\"risk\"" : c.tags.size || /^(after|new|now|이후|지금)/i.test(c.title) ? " data-st=\"ok\"" : "") + ">" +
    (c.title ? "<h3>" + inline(c.title) + "</h3>" : "") + "<ul>" + c.items.map((i) => "<li>" + inline(i) + "</li>").join("") + "</ul></div>").join("") + "</div>";
}

function kpis(lines) {
  const cards = [];
  for (const raw of lines) {
    const [l, t] = tagged(raw.trim()); if (!l) continue;
    const m = l.match(/^(.+?)\s*[:：]\s*(.+)$/); if (!m) { problems.push("kpis line: " + l); continue; }
    // a leading number is big, the rest small; a date or version stays text, and only a number with a digit-free rest counts up
    const n = m[2].trim().match(/^(-?[\d,]*\.?\d+)(?![-.\/:\d])(\s*)(.*)$/);   // a written space before a word unit stays ("44 vs 26")
    const val = n ? "<span" + (/\d/.test(n[3]) ? "" : " data-count=\"" + n[1].replace(/,/g, "") + "\"") + ">" + esc(n[1]) + "</span>" + (n[3] ? (n[2] && /^\p{L}{2}/u.test(n[3]) ? " " : "") + "<span class=\"unit\">" + esc(n[3]) + "</span>" : "") : esc(m[2].trim());
    const fr = m[2].trim().match(/^(\d+)\s*\/\s*(\d+)\b/), waffle = fr && +fr[2] > 0 && +fr[1] <= +fr[2] && +fr[2] <= 100 ? "<ve-waffle value=\"" + Math.round((fr[1] / fr[2]) * 100) + "\" label=\"" + esc(m[1].trim() + ": " + m[2].trim()) + "\"></ve-waffle>" : "";
    cards.push("<div class=\"kpi" + (t.has("key") ? " is-st" : "") + (/✗|오류|에러|실패|정지|error|fail|outage/i.test(m[1]) ? " is-risk" : "") + (!n && cells(m[2].trim()) > 9 ? " is-long" : "") + "\"><span class=\"ve-label\">" + esc(m[1].trim()) + "</span><span class=\"val\">" + val + "</span>" + waffle + "</div>");
  }
  return cards.length ? "<div class=\"kpis\">" + cards.join("") + "</div>" : null;
}

// kit: the model's own kit HTML, passed through (user, 2026-12-01). Its style= attributes are dropped, so the theme holds. A
// script, style, on* handler, hand-drawn <svg> or <ve-flow> (boxes go in flow blocks), over 4 KB, or a tag that does not close
// leaves the block unread, shown as code, so one bad block never stops the render of the whole page.
const OPTIONAL_END = new Set("html head body p li dt dd tr td th thead tbody tfoot option optgroup colgroup caption rb rt rp".split(" "));   // as render.mjs
function kit(lines) {
  const html = lines.join("\n").trim().replace(/<[^>]+>/g, (t) => t.replace(/\s+style\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")), doc = parseHtml(html);
  const why = /<(script|style|svg|ve-flow)\b|<[^>]*\son\w+\s*=/i.test(html) ? "script, style, svg, ve-flow or on* handler" : html.length > 4096 ? "over 4 KB"
    : doc.strays.some((s) => !OPTIONAL_END.has(s.name)) || find(doc, (x) => !x.selfClose && !x.closeRaw && !OPTIONAL_END.has(x.name)).length ? "a tag that does not close" : "";
  if (why) { problems.push("kit block: " + why); return null; }
  return html || null;
}

function bars(lines, caption) {
  const rows = []; let unit;
  for (const raw of lines) {
    const [l, t] = tagged(raw.trim()); if (!l) continue;
    const m = l.match(/^(.+?)\s*[:：]\s*(-?[\d,]*\.?\d+)\s*(.*)$/);
    if (!m) { problems.push("bars line: " + l); continue; }
    unit ??= m[3].trim();
    rows.push({ label: m[3].trim() === unit ? m[1].trim() : m[1].trim() + " (" + m[3].trim() + ")", value: m[2].replace(/,/g, ""), hot: t.has("key") });
  }
  if (!rows.length) return null;
  return "<ve-bars" + (unit ? " unit=\"" + esc(unit) + "\"" : "") + " label=\"" + esc(plain(caption)) + "\">" + rows.map((r) => "<ve-bar value=\"" + r.value + "\"" + (r.hot ? " hot" : "") + ">" + esc(r.label) + "</ve-bar>").join("") + "</ve-bars>";
}

export function page(md, name = "") {
  const L = md.replace(/\r/g, "").split("\n"), out = [], sections = [];
  let h1 = "", lead = "", i = 0, para = [], list = null, table = [], open = false, lastHead = "";
  const flushPara = () => { if (para.length) { const t = para.join(" "); const cm = t.match(/^\**(note|참고|주의|warning|위험|risk|결론|conclusion)\**\s*[:：]\**\s*(.+)$/i);
    if (h1 && !lead && !out.length && !open) lead = t;
    else if (cm) out.push("<aside class=\"note\">" + chip(cm[1], /주의|warning/i.test(cm[1]) ? "warn" : /위험|risk/i.test(cm[1]) ? "risk" : /결론|conclusion/i.test(cm[1]) ? "ok" : "info") + "<p>" + inline(cm[2]) + "</p></aside>");
    else out.push("<p>" + inline(t) + "</p>"); para = []; } };
  const flushList = () => { if (!list) return;
    // a list of 2+ items that each open with **bold** reads as cards: the bold is the title (a status word in it, a chip), the rest the body
    const c = list.items.map((x) => x.match(/^\*\*([^*]+)\*\*(?:\s*[—–:：.-]\s*|\s+|$)(.*)$/));
    // the run of bold-led items at the start becomes cards when it has 2+; the plain items after it stay a list
    const k = c.findIndex((x) => !x), n = k < 0 ? c.length : k;
    if (n >= 2) { out.push("<div class=\"cases\">" + c.slice(0, n).map(([, t, b]) => { const [w, ...r] = t.trim().split(/\s+/), whole = status(t), st = whole || (/^[^a-z]/i.test(plain(w)) && status(w));   // an English first word ("No cache") is the title's own
      return "<div class=\"case\"" + (st ? " data-st=\"" + st + "\"" : "") + ">" + (st ? chip(whole ? t : w, st) : "") + (whole ? "" : "<h3>" + inline(st ? r.join(" ") : t) + "</h3>") + (b ? "<p>" + inline(b) + "</p>" : "") + "</div>"; }).join("") + "</div>"); list.items = list.items.slice(n); }
    if (list.items.length) out.push("<" + list.tag + (list.tag === "ol" && list.items.length >= 3 ? " class=\"steps\"" : "") + ">" + list.items.map((x) => "<li>" + inline(x) + "</li>").join("") + "</" + list.tag + ">");
    list = null; };
  const flushTable = () => { if (table.length) {
    const cellsOf = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const [head, ...rest] = table.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r)).map(cellsOf);
    // a status word in a cell, or any short cell under a status heading, is a chip
    const sc = head.map((h) => /^(상태|status|결과|판정|state|result)$/i.test(plain(h)));
    const td = (c, tag, j) => { const st = tag === "td" && (status(c) || (sc[j] && c && cells(c) <= 12 && "info"));
      return "<" + tag + (/^[-+]?[\d.,]+\s*[%a-zA-Z]{0,3}$/.test(c) ? " class=\"num\"" : "") + ">" + (st ? chip(c, st) : inline(c)) + "</" + tag + ">"; };
    out.push("<div class=\"ve-table\"><table><thead><tr>" + head.map((c, j) => td(c, "th", j)).join("") + "</tr></thead><tbody>" + rest.map((r) => "<tr>" + r.map((c, j) => td(c, "td", j)).join("") + "</tr>").join("") + "</tbody></table></div>");
    // the first column of 3+ positive numbers in one unit (not ids, years or dates, not all equal) is drawn as bars after the table
    const ms = head.map((h, j) => j && !/^(#|id|no\.?|번호|year|연도|date|날짜|version|버전)$/i.test(plain(h)) && rest.map((r) => (r[j] || "").match(/^\+?([\d,]*\.?\d+)\s*([^\d\s]{0,4})$/)));
    // long row names would shrink the drawn labels under 12 px at 390 px, so only short ones get bars
    const j = rest.length >= 3 && rest.every((r) => cells(plain(r[0] || "")) <= 20) ? ms.findIndex((x) => x && x.every(Boolean) && new Set(x.map((m) => m[2])).size === 1 && new Set(x.map((m) => m[1])).size > 1) : -1;
    // a colon in the row name would end bars()' label early and a "+" is no value; bars the renderer makes add no UNPARSED line
    const p0 = problems.length, bf = j > 0 && bars(rest.map((r) => plain(r[0]).replace(/[:：]/g, " ") + ": " + r[j].replace(/^\+/, "")), head[j]); problems.length = p0;
    if (bf) out.push("<figure>" + bf + "<figcaption><span class=\"fig-n\"></span>" + inline(head[j]) + "</figcaption></figure>");
    table = []; } };
  const flush = () => { flushPara(); flushList(); flushTable(); };
  for (; i < L.length; i++) {
    const line = L[i], fence = line.match(/^\s*(`{3,}|~{3,})\s*([\w-]*)\s*(.*)$/);
    if (fence) {
      flush(); const body = [];
      for (i++; i < L.length && !L[i].trim().startsWith(fence[1]); i++) body.push(L[i]);
      const kind = fence[2].toLowerCase(), cap = fence[3].trim().replace(/^(caption|캡션)\s*[:：]\s*/i, "") || lastHead || h1;
      const fig = kind === "flow" ? flow(body, cap, sections.length) : kind === "compare" ? compare(body) : kind === "bars" ? bars(body, cap) : kind === "kpis" ? kpis(body) : kind === "kit" ? kit(body) : undefined;
      if (fig === null) problems.push("unparsed " + kind + " block");
      if (fig) out.push(kind === "kit" && /^<figure\b/i.test(fig) ? fig : "<figure>" + fig + "<figcaption><span class=\"fig-n\"></span>" + inline(cap) + "</figcaption></figure>");   // a kit part in its own <figure> is not wrapped twice
      else out.push("<pre><code>" + esc(body.join("\n")) + "</code></pre>");
      continue;
    }
    let m;
    if ((m = line.match(/^#\s+(.*)$/)) && !h1) { flush(); h1 = m[1].trim(); continue; }
    if ((m = line.match(/^#{1,2}\s+(.*)$/))) { flush(); if (open) out.push("</section>"); const id = "s" + (sections.length + 1); sections.push([id, m[1].trim()]); lastHead = m[1].trim();
      out.push("<section id=\"" + id + "\" style=\"--hue: var(--h" + sections.length % 6 + ")\"><div class=\"sec-head\"><span class=\"ve-label\">" + String(sections.length).padStart(2, "0") + "</span><h2>" + inline(m[1].trim()) + "</h2></div>"); open = true; continue; }
    if ((m = line.match(/^#{3,6}\s+(.*)$/))) { flush(); out.push("<h3>" + inline(m[1].trim()) + "</h3>"); continue; }
    if (/^\s*\|/.test(line)) { flushPara(); flushList(); table.push(line); continue; } else flushTable();
    if ((m = line.match(/^\s*([-*]|\d+[.)])\s+(.*)$/))) { flushPara(); const tag = /\d/.test(m[1]) ? "ol" : "ul"; if (list && (list.tag !== tag || !/^\s/.test(line) && false)) flushList(); list ??= { tag, items: [] }; list.items.push(m[2]); continue; }
    if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += " " + line.trim(); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flush(); const p = m[1].trim() ? "<p>" + inline(m[1]) + "</p>" : "";   // consecutive "> " lines are one callout
      if (/^>/.test(L[i - 1] ?? "") && /^<aside class="note"><p>/.test(out.at(-1) ?? "")) out[out.length - 1] = out.at(-1).replace(/<\/aside>$/, p + "</aside>"); else if (p) out.push("<aside class=\"note\">" + p + "</aside>"); continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); continue; }
    if (!line.trim()) { flush(); continue; }
    flushList(); para.push(line.trim());
  }
  flush(); if (open) out.push("</section>");
  const all = md, lang = /[가-힣]/.test(all) ? "ko" : /[぀-ヿ]/.test(all) ? "ja" : /[一-鿿]/.test(all) ? "zh" : "en";
  // the headline gets a measure that keeps it to about two lines in any script: wide characters count two cells
  // and a headline longer than two full lines (about 56 cells at 68 px in the 1037 px column) steps its size down, to 3/4 at most
  // eyebrow: project · branch from explain.sh; meta: time · model from the file name
  const tm = name.match(/^turn-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)\d\d-\d+-(.+?)(\.src\.html)?$/), project = process.env.VE_PROJECT || "";
  const measure = Math.min(34, Math.max(16, Math.ceil(cells(plain(h1)) / 2) + 2)), scale = Math.max(0.75, Math.min(1, 56 / cells(plain(h1))));
  return "<!doctype html>\n<html lang=\"" + lang + "\" data-register=\"blueprint\" data-theme=\"" + themes[[...name.replace(/^(turn-\d+-\d+-\d+)-.*$/, "$1")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % themes.length] + "\">\n<head>\n<title>" + esc(plain(h1)) + "</title>\n<link rel=\"stylesheet\" href=\"kit.css\" data-ve-kit>\n" +
    // [gone] keeps the kit's red dashed box but not its struck-through text, which is unreadable at label size (user, 2026-12-02)
    "<style>svg .ve-n.is-gone text { text-decoration: none; }\n" + css + "</style>\n</head>\n<body><main>\n<header>" + (project ? "<p class=\"eyebrow\">" + esc(project).split(" · ").map((x) => "<span>" + x + "</span>").join(" · ") + "</p>" : "") + "<h1 style=\"max-width: " + measure + "ch" + (scale < 1 ? "; font-size: calc(var(--t-h1) * " + scale.toFixed(2) + ")" : "") + "\">" + inline(h1).replace(/[✗✓]/g, (c) => "<span class=\"sym " + (c === "✗" ? "risk" : "ok") + "\">" + c + "</span>") + "</h1>" +
    (lead ? "<p class=\"lead\">" + inline(lead) + "</p>" : "") + (tm ? "<p class=\"meta\">" + tm.slice(1, 4).join("-") + " " + tm[4] + ":" + tm[5] + " · " + esc(tm[6]) + "</p>" : "") + "</header>\n" + out.join("\n") + "\n</main></body>\n</html>\n";
}

if (process.argv[2]) {
  writeFileSync(process.argv[3], page(readFileSync(process.argv[2], "utf8"), process.argv[3].split("/").pop()));
  for (const p of problems) console.error("UNPARSED " + p);
}
