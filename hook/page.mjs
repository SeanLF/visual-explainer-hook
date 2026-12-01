// page.mjs <page.md> <out.src.html>: lay out an explainer's Markdown page as a kit page. The model writes content
// (headline, lead, sections, fenced flow / compare / bars blocks); every position and size is decided here or in the kit.
import { readFileSync, writeFileSync } from "node:fs";
import { cells } from "../plugins/visual-explainer/kit/flow.mjs";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const inline = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
const plain = (s) => s.replace(/[`*]/g, "");
// trailing [key] [new] [gone] tags of a line
const tagged = (line) => { const t = new Set(); let m; while ((m = line.match(/\s*\[(key|new|gone)\]\s*$/i))) { t.add(m[1].toLowerCase()); line = line.slice(0, m.index); } return [line.trim(), t]; };
export const problems = [];

function flow(lines, caption) {
  const nodes = [], edges = [], byName = new Map(), bands = []; let lane = 0, prev = null;
  const node = (name) => { const k = lane + "\0" + name; if (!byName.has(k)) { const n = { id: "n" + (nodes.length + 1), name, lane, sub: "", tags: new Set(), i: nodes.length }; nodes.push(n); byName.set(k, n); } return byName.get(k); };
  for (const raw of lines) {
    const l = raw.trim(); if (!l) continue;
    // [lane] or [a band name] alone on a line starts a band; a name becomes the band's label
    const bm = l.match(/^\[([^\]]+)\]$/);
    if (bm && !/^(key|new|gone)$/i.test(bm[1])) { if (nodes.some((n) => n.lane === lane)) lane++; if (!/^lane$/i.test(bm[1])) bands[lane] = plain(bm[1]); prev = null; continue; }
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
  const cols = Math.max(...rank.values()) + 1, w = Math.min(220, Math.max(140, 16 + Math.max(...nodes.map((n) => Math.max(cells(n.name) * 124 / 28 + 8, cells(n.sub) * 8.72 / 2)))));
  const lineW = (s) => Math.max(...s.split("\n").map((x) => (cells(x) * 8.72 > 200 ? cells(x) * 4.36 + 8 : cells(x) * 8.72)));
  // a label of more than two lines (stacked arrows) has no room above a row, so its flow runs top-down, where the row gap grows
  const nLines = (s) => (s ? s.split("\n").reduce((k, x) => k + (cells(x) * 8.72 > 200 ? 2 : 1), 0) : 0);
  const gx = Math.max(124, ...edges.map((e) => lineW(e.label) + 16)), down = cols > 1 && (cols * w + (cols - 1) * gx + 32 > 984 * 14 / 12 || edges.some((e) => nLines(e.label) > 2));
  const at = (n) => (down ? [row.get(n), rank.get(n) + 1] : [rank.get(n) + 1, row.get(n)]).join(" ");
  const flag = (t, key) => [...t].map((x) => " " + (x === "key" ? key : x)).join("");
  return "<ve-flow label=\"" + esc(plain(caption)) + "\">\n" +
    [...Array(lane + 1).keys()].map((ln) => { const ns = nodes.filter((n) => n.lane === ln).map((n) => "  <ve-node id=\"" + n.id + "\" at=\"" + at(n) + "\"" + (n.sub ? " sub=\"" + esc(n.sub) + "\"" : "") + flag(n.tags, "key") + ">" + esc(n.name) + "</ve-node>\n").join("");
      return bands[ln] ? "<ve-region id=\"b" + ln + "\" label=\"" + esc(bands[ln]) + "\">\n" + ns + "</ve-region>\n" : ns; }).join("") +
    edges.filter((e) => e.a !== e.b).map((e) => "  <ve-edge from=\"" + e.a.id + "\" to=\"" + e.b.id + "\"" + (e.label ? " label=\"" + esc(e.label).replace(/\n/g, "&#10;") + "\"" : "") + flag(e.tags, "hot") + "/>\n").join("") + "</ve-flow>";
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
  return "<div class=\"cases\">" + cols.map((c) => "<div class=\"case" + (c.tags.has("key") || c.tags.has("new") ? " is-lit" : "") + "\"" + (c.tags.has("gone") ? " data-st=\"risk\"" : c.tags.size ? " data-st=\"ok\"" : "") + ">" +
    (c.title ? "<h3>" + inline(c.title) + "</h3>" : "") + "<ul>" + c.items.map((i) => "<li>" + inline(i) + "</li>").join("") + "</ul></div>").join("") + "</div>";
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

export function page(md) {
  const L = md.replace(/\r/g, "").split("\n"), out = [], sections = [];
  let h1 = "", lead = "", i = 0, para = [], list = null, table = [], open = false, lastHead = "";
  const flushPara = () => { if (para.length) { const t = para.join(" "); if (h1 && !lead && !out.length && !open) lead = t; else out.push("<p>" + inline(t) + "</p>"); para = []; } };
  const flushList = () => { if (list) { out.push("<" + list.tag + ">" + list.items.map((x) => "<li>" + inline(x) + "</li>").join("") + "</" + list.tag + ">"); list = null; } };
  const flushTable = () => { if (table.length) {
    const cellsOf = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const [head, ...rest] = table.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r)).map(cellsOf);
    const td = (c, tag) => "<" + tag + (/^[-+]?[\d.,]+\s*[%a-zA-Z]{0,3}$/.test(c) ? " class=\"num\"" : "") + ">" + inline(c) + "</" + tag + ">";
    out.push("<div class=\"ve-table\"><table><thead><tr>" + head.map((c) => td(c, "th")).join("") + "</tr></thead><tbody>" + rest.map((r) => "<tr>" + r.map((c) => td(c, "td")).join("") + "</tr>").join("") + "</tbody></table></div>"); table = []; } };
  const flush = () => { flushPara(); flushList(); flushTable(); };
  for (; i < L.length; i++) {
    const line = L[i], fence = line.match(/^\s*(`{3,}|~{3,})\s*([\w-]*)\s*(.*)$/);
    if (fence) {
      flush(); const body = [];
      for (i++; i < L.length && !L[i].trim().startsWith(fence[1]); i++) body.push(L[i]);
      const kind = fence[2].toLowerCase(), cap = fence[3].trim() || lastHead || h1;
      const fig = kind === "flow" ? flow(body, cap) : kind === "compare" ? compare(body) : kind === "bars" ? bars(body, cap) : undefined;
      if (fig === null) problems.push("unparsed " + kind + " block");
      if (fig) out.push("<figure>" + fig + "<figcaption><span class=\"fig-n\"></span>" + inline(cap) + "</figcaption></figure>");
      else out.push("<pre><code>" + esc(body.join("\n")) + "</code></pre>");
      continue;
    }
    let m;
    if ((m = line.match(/^#\s+(.*)$/)) && !h1) { flush(); h1 = m[1].trim(); continue; }
    if ((m = line.match(/^#{1,2}\s+(.*)$/))) { flush(); if (open) out.push("</section>"); const id = "s" + (sections.length + 1); sections.push([id, m[1].trim()]); lastHead = m[1].trim();
      out.push("<section id=\"" + id + "\"><h2>" + inline(m[1].trim()) + "</h2>"); open = true; continue; }
    if ((m = line.match(/^#{3,6}\s+(.*)$/))) { flush(); out.push("<h3>" + inline(m[1].trim()) + "</h3>"); continue; }
    if (/^\s*\|/.test(line)) { flushPara(); flushList(); table.push(line); continue; } else flushTable();
    if ((m = line.match(/^\s*([-*]|\d+[.)])\s+(.*)$/))) { flushPara(); const tag = /\d/.test(m[1]) ? "ol" : "ul"; if (list && (list.tag !== tag || !/^\s/.test(line) && false)) flushList(); list ??= { tag, items: [] }; list.items.push(m[2]); continue; }
    if (list && /^\s{2,}\S/.test(line)) { list.items[list.items.length - 1] += " " + line.trim(); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flush(); out.push("<blockquote><p>" + inline(m[1]) + "</p></blockquote>"); continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); continue; }
    if (!line.trim()) { flush(); continue; }
    flushList(); para.push(line.trim());
  }
  flush(); if (open) out.push("</section>");
  const all = md, lang = /[가-힣]/.test(all) ? "ko" : /[぀-ヿ]/.test(all) ? "ja" : /[一-鿿]/.test(all) ? "zh" : "en";
  // the headline gets a measure that keeps it to about two lines in any script: wide characters count two cells
  // and a headline longer than two full lines (about 56 cells at 68 px in the 1037 px column) steps its size down, to 3/4 at most
  const measure = Math.min(34, Math.max(16, Math.ceil(cells(plain(h1)) / 2) + 2)), scale = Math.max(0.75, Math.min(1, 56 / cells(plain(h1))));
  const nav = sections.length >= 4 ? "<nav class=\"ve-toc\" aria-label=\"Sections\"><div>" + sections.map(([id, t]) => "<a href=\"#" + id + "\">" + inline(t) + "</a>").join("") + "</div><span class=\"pos\"></span></nav>\n" : "";
  return "<!doctype html>\n<html lang=\"" + lang + "\">\n<head>\n<title>" + esc(plain(h1)) + "</title>\n<link rel=\"stylesheet\" href=\"kit.css\" data-ve-kit>\n</head>\n<body>" + nav + "<main>\n<header><h1 style=\"max-width: " + measure + "ch" + (scale < 1 ? "; font-size: calc(var(--t-h1) * " + scale.toFixed(2) + ")" : "") + "\">" + inline(h1) + "</h1>" +
    (lead ? "<p class=\"lead\">" + inline(lead) + "</p>" : "") + "</header>\n" + out.join("\n") + "\n</main></body>\n</html>\n";
}

if (process.argv[2]) {
  writeFileSync(process.argv[3], page(readFileSync(process.argv[2], "utf8")));
  for (const p of problems) console.error("UNPARSED " + p);
}
