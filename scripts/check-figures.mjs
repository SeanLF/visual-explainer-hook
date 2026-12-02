import assert from "node:assert/strict";
import { renderPage } from "../plugins/visual-explainer/kit/render.mjs";

// references/kit.md: the render numbers each .fig-n in page order, fills links to a figure, and stops on tags that never close.
const page = (body) => `<!doctype html><html lang="en"><head><title>t</title><link rel="stylesheet" href="kit.css" data-ve-kit></head><body><main>\n${body}\n</main></body></html>`;
const fig = (id, n = "") => `<figure id="${id}"><figcaption><span class="fig-n">${n}</span>claim</figcaption></figure>`;

const numbered = renderPage(page(`${fig("a", "Fig. 7")}<figure><figcaption><span class="fig-n">Key</span>k</figcaption></figure>${fig("b")}<p>See <a href="#b"></a> and <a href="#a">Fig. 9</a>.</p>`));
assert.deepEqual(numbered.errors, []);
assert.deepEqual([...numbered.html.matchAll(/<span class="fig-n">([^<]*)<\/span>/g)].map((m) => m[1]), ["Fig. 1", "Key", "Fig. 2"]);
assert.match(numbered.html, /See <a href="#b">Fig\. 2<\/a> and <a href="#a">Fig\. 1<\/a>/);
assert.equal(renderPage(numbered.html).html, numbered.html);

// on a page a <ve-flow> box grows to its text (140-220 units); text past two lines at 220 wraps on and warns, and a word is cut only when it alone is wider than the box
const box = (t, sub = "") => renderPage(page(`<figure><ve-flow label="l"><ve-node id="a" at="1 1"${sub && ` sub="${sub}"`}>${t}</ve-node></ve-flow></figure>`)).warnings;
assert.deepEqual(box("abcdefghijklmn", "deleteProject()1"), []);
assert.deepEqual(box("세션 토큰 갱신"), []);
assert.deepEqual(box("Auth\n          service"), []);
assert.deepEqual(box("abcdefghijklmno", "토큰 저장소 위치 확인"), []);
const cut = renderPage(page(`<figure><ve-flow label="l"><ve-node id="a" at="1 1">explain.sh : ~/.claude/settings.json 의 language 읽기</ve-node></ve-flow></figure>`));
assert.match(cut.warnings.join(), /takes 3 lines in its box/); assert.match(cut.html, />[^<]*settings\.json[^<]*<\/text>/);
assert.match(box("API", "turn-20261201-213732-3317774, model-written kit HTML, main 6a1e52c").join(), /takes 3 lines in its box/);

assert.deepEqual(renderPage(page(`${fig("a")}<a href="#c"></a>`)).errors, ['line 2 <a>: href="#c" names no numbered <figure>']);
assert.deepEqual(renderPage(page(`<details><summary>More</summary>\n${fig("a")}`)).errors, ["line 2 <details>: never closed; add </details>"]);
assert.deepEqual(renderPage(page(`${fig("a")}\n</figure><p>ok</p>`)).errors, ["line 3 </figure>: closes nothing; remove it"]);
assert.deepEqual(renderPage(page(fig("a")).replace("</main>", "</main>\n<script>let x = 1;")).errors, ["line 4 <script>: never closed; add </script>"]);

// a <ve-flow> arrow avoids boxes: a turn takes the other corner or crosses in an empty gap, a straight arrow hops over its row; with every way blocked it warns
const route = (nodes, edges) => renderPage(page(`<figure><ve-flow label="l">${nodes}${edges}</ve-flow></figure>`));
const tree = route('<ve-node id="p" at="1 2">P</ve-node><ve-node id="a" at="2 1">A</ve-node><ve-node id="b" at="2 2">B</ve-node>', '<ve-edge from="p" to="a"/><ve-edge from="p" to="b"/>');
assert.deepEqual(tree.warnings, []);
assert.match(tree.html, /d="M86 136V48H280"/); // up out of P, then right into A, clear of B
const block = route('<ve-node id="a" at="1 1">A</ve-node><ve-node id="b" at="2 2">B</ve-node><ve-node id="c" at="2 1">C</ve-node><ve-node id="d" at="1 2">D</ve-node>', '<ve-edge from="a" to="b"/>');
assert.deepEqual(block.warnings, []);
assert.match(block.html, /d="M156 48H218V168H280"/); // both turns blocked: across in the empty gap beside B's column
const shut = route('<ve-node id="a" at="1 1">A</ve-node><ve-node id="b" at="3 2">B</ve-node><ve-node id="c" at="3 1">C</ve-node><ve-node id="d" at="1 2">D</ve-node><ve-node id="e" at="1.5 1.5">E</ve-node><ve-node id="f" at="2.5 1.5">F</ve-node>', '<ve-edge from="a" to="b"/>');
assert.match(shut.warnings.join(), /the arrow from a to b runs under box c; move that box out of its way/);
const hop = route('<ve-node id="a" at="1 1">A</ve-node><ve-node id="b" at="2 1">B</ve-node><ve-node id="c" at="3 1">C</ve-node>', '<ve-edge from="a" to="c"/>');
assert.deepEqual(hop.warnings, []);
assert.match(hop.html, /d="M86 16V-12H614V16"/); // a straight arrow past B hops over its row
// a <ve-stack> label is kept inside the drawing by its real width, a wide (CJK) character taking two
assert.match(renderPage(page('<figure><ve-stack label="l"><ve-bar value="97">A</ve-bar><ve-bar value="3">잘림 확인 건수</ve-bar></ve-stack></figure>')).html, /<text x="736" y="62">잘림 확인 건수 3<\/text>/);
// on a page box text is never squeezed: the box grows to it, or it wraps (above)
assert.doesNotMatch(renderPage(page('<figure><ve-flow label="l"><ve-node id="a" at="1 1">abcdefghijklmno</ve-node></ve-flow></figure>')).html, /textLength/);
assert.doesNotMatch(renderPage(page('<figure><ve-flow label="l"><ve-node id="a" at="1 1">abcdefghijklmnopqrstu</ve-node></ve-flow></figure>')).html, /textLength/);

// a <ve-flow> wider than a page column (5 boxes in a row) warns, and its layout stays as written; a long label beside a vertical arrow wraps, so 4 still fit
const flow = (n) => renderPage(page(`<figure><ve-flow label="l">${[...Array(n)].map((_, i) => `<ve-node id="n${i}" at="${i + 1} 1">N</ve-node>`).join("")}</ve-flow></figure>`));
assert.deepEqual(flow(4).warnings, []);
assert.match(flow(5).warnings.join(), /needs 1053 px to keep labels at 12 px, wider than a page column/);
assert.match(flow(5).html, /ve-flow"[^>]*viewBox="\S+ \S+ 1228 96"/);
assert.deepEqual(renderPage(page(`<figure><ve-flow label="l"><ve-node id="a" at="4 1">A</ve-node><ve-node id="b" at="4 2">B</ve-node><ve-edge from="a" to="b" label="retries with exponential backoff later"/></ve-flow></figure>`)).warnings, []);

console.log("Figure check passed");
