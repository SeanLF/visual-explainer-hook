#!/usr/bin/env bash
# Self-check for explain.sh: stage-1 filter, mid-turn capture, compact sync, append-only journal, failure logging. Stub pi, no model calls.
set -u
H=$(dirname "$(readlink -f "$0")")
s=$(mktemp -d); t=$s/visual-explainer-hook; mkdir -p "$t"; trap 'rm -rf "$s"' EXIT   # $t = the data dir under XDG_STATE_HOME=$s
# stub pi: records stdin + args; answers with $t/md if it exists (a page), else SKIP if $t/ok exists, else fails.
# stub xdg-open: a test never opens a browser.
mkdir -p "$t/bin"; printf '#!/bin/sh\ncat >"%s/stdin"; printf "%%s\\n" "$@" >"%s/args"; [ -f "%s/md" ] && { cat "%s/md"; exit 0; }; [ -f "%s/ok" ] && { echo SKIP; exit 0; }; echo "Error: stub pi failed"; exit 1\n' "$t" "$t" "$t" "$t" "$t" "$t" >"$t/bin/pi"; chmod +x "$t/bin/pi"
printf '#!/bin/sh\nexit 0\n' >"$t/bin/xdg-open"; chmod +x "$t/bin/xdg-open"
fails=0; sid=s1; declare -A c
# run <name> <prompt> <reply> [extra transcript line]  -> prints the entry count delta in logs/$sid.md
run() {
  printf '{"type":"user","message":{"role":"user","content":%s}}\n' "$(jq -Rn --arg s "$2" '$s')" >"$t/tr.jsonl"
  [ -n "${4:-}" ] && printf '%s\n' "$4" >>"$t/tr.jsonl"
  jq -n --arg tp "$t/tr.jsonl" --arg r "$3" --arg s "$sid" '{transcript_path:$tp, cwd:"/x", session_id:$s, last_assistant_message:$r}' >"$t/in.json"
  before=$(grep -c '^## turn-' "$t/logs/$sid.md" 2>/dev/null); before=${before:-0}
  PATH="$t/bin:$PATH" XDG_STATE_HOME="$s" VISUAL_EXPLAINER_OUTPUT_DIR="$s/out" EXPLAIN_BG=1 "$H/explain.sh" "$t/in.json" >"$t/out" 2>&1
  after=$(grep -c '^## turn-' "$t/logs/$sid.md" 2>/dev/null); echo $(( ${after:-0} - before ))
}
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1 (got $2, want $3)"; fails=$((fails+1)); fi; }
long=$'a\nb\nc\nd\ne'

check "stray Enter is skipped"      "$(run enter 'ㅇㅇ' "$long")" 0
check "slash command is skipped"    "$(run slash '<command-name>/clear</command-name>' "$long")" 0
check "short reply still goes on"   "$(run short 'what changed here?' $'one\ntwo')" 1
check "normal turn is logged"       "$(run normal 'explain the hook flow' "$long")" 1
check "pi failure lands in run log" "$(grep -c 'Error: stub pi failed' "$t/out")" 1   # one per model line in explain.sh
check "no page marker on failure"   "$(grep -c '^→ page' "$t/logs/$sid.md")" 0
run midturn 'first ask' "$long" '{"type":"attachment","attachment":{"type":"queued_command","prompt":"second ask typed mid-turn"}}' >/dev/null
check "mid-turn input is captured"  "$(grep -c '(added mid-turn) second ask typed mid-turn' "$t/logs/$sid.md")" 1
cs='{"type":"user","uuid":"11111111-2222-3333-4444-555555555555","isCompactSummary":true,"message":{"role":"user","content":"Summary of the earlier session"}}'
run compact 'ask before auto-compact' "$long" "$cs" >/dev/null
check "compact summary is not the prompt" "$(grep -c '^ask before auto-compact$' "$t/logs/$sid.md")" 1
run compact2 'next ask after compact' "$long" "$cs" >/dev/null
check "compact summary copied once" "$(grep -c '^## compact ' "$t/logs/$sid.md")" 1
check "ctx starts at the compact"   "$(sed -n 2p "$t/stdin" | grep -c '^## compact ')" 1   # line 1 is <log>
check "ctx drops pre-compact turns" "$(grep -c 'explain the hook flow' "$t/stdin")" 0
check "contract replaces pi prompt" "$(grep -c -e "^--system-prompt$" -e "^--no-skills$" -e "^You turn the latest turn" "$t/args")" 3
check "format sheet follows it"     "$(grep -c "^# Page format$" "$t/args")" 1
check "kit.md named, not preloaded" "$(grep -c "^<doc path=" "$t/args") $(grep -c 'visual-explainer/references/kit.md first' "$t/args") $(grep -c '{KIT}' "$t/args")" "0 1 0"
check "tools are read only"         "$(grep -A1 -x -- --tools "$t/args" | tail -1)" read
check "no page path or figure line" "$(grep -c -e "Page source path" -e "^Figures:" -e "^Final reply:" "$t/stdin")" 0
sid=s2; mkdir -p "$t/logs"; head -c 60000 /dev/zero | tr '\0' x >"$t/logs/s2.md"; run other 'a second session' "$long" >/dev/null
check "no size cap"                 "$(( $(wc -c <"$t/stdin") > 60000 ))" 1
check "sessions do not mix"         "$(grep -c 'next ask after compact' "$t/stdin")" 0
sid=s3; touch "$t/ok"; run first 'first ask in s3' "$long" >/dev/null; run second 'second ask in s3' "$long" >/dev/null
check "next run sends only new lines" "$(grep -c 'first ask in s3' "$t/stdin")$(grep -c 'second ask in s3' "$t/stdin")" 01
check "one journal per segment"     "$(ls "$t"/sessions/s3.*.jsonl | wc -l)" 1
check "per-run view for status.sh"  "$(grep -l '"id":"turn-' "$t"/runs/turn-*-m3.jsonl | wc -l | awk '{print ($1 >= 2)}')" 1
j3=$(ls "$t"/sessions/s3.*.jsonl); printf '{"type":"message","message":{"role":"assistant","usage":{"input":600000,"cacheRead":0,"output":0}}}\n' >>"$j3"
run third 'third ask in s3' "$long" >/dev/null
check "journal restarts past 512k"  "$(grep -c 'first ask in s3' "$t/stdin") $(ls "$t"/sessions/s3.*.jsonl.2* | wc -l)" "1 1"
# comment line, blank line, end-of-line comment, and a last line with no newline
printf '# comment\nm3 minimax/MiniMax-M3:off   # note\n\nqwen4 qwen-token-plan/qwen4-max-preview' >"$t/models"; rm -f "$t/ok"
run models 'ask with a models file' "$long" >/dev/null
check "models file runs each line"  "$(grep -c 'Error: stub pi failed' "$t/out")" 2
check "end-of-line comment ignored" "$(grep -c 'not found' "$t/out")" 0
# the reply is the page: Markdown in, a rendered page out, a page marker in the log, no ERROR line
rm -f "$t/models"; printf '# A page from the reply\nOne lead sentence.\n\n```flow The figure\nA -> B : step\n```\n' >"$t/md"; sid=s4
run page 'a turn that gets a page' "$long" >/dev/null
check "reply becomes a page"        "$(ls "$s"/out/turn-*-m3.html 2>/dev/null | wc -l)" 1
check "page passes the visual check" "$(grep -c '✓ Visual check' "$t/out")" 1
check "no ERROR line"               "$(grep -c '^ERROR' "$t/out")" 0
check "page marker in the log"      "$(grep -c '^→ page: turn-.*-m3.html | A page from the reply$' "$t/logs/s4.md")" 1
check "checks in the run view"      "$(grep -h '"type":"check"' "$t"/runs/turn-*-m3.jsonl | jq -c '[.x, .unparsed, .kept[1]]')" "[0,0,0]"
rm -f "$t/md"
# a journal that ran another thinking level than the models line asks (HISTORY mistake 13) gets an ERROR line
touch "$t/ok"; printf 'ds q/deepseek:off\n' >"$t/models"; mkdir -p "$t/sessions"
for l in low off; do sid=s5$l; printf '{"type":"session"}\n{"type":"thinking_level_change","thinkingLevel":"%s"}\n' $l >"$t/sessions/$sid.start-ds.jsonl"
  run think$l 'a turn on a clamped model' "$long" >/dev/null; c[$l]=$(grep -c '^ERROR thinking' "$t/out"); done
check "thinking mismatch is an ERROR" "${c[low]} ${c[off]}" "1 0"
rm -f "$t/ok" "$t/models"
# page.mjs blocks: a kit block with a script, style or on* handler stays unread; a kit part in its own <figure> is not
# wrapped again; a kpis value with a second number (a date, "a -> b") stays text
printf '# K\nLead.\n\n```kit A\n<style>p{}</style>\n```\n\n```kit B\n<div onclick="x()">b</div>\n```\n\n```kit C\n<figure><p>c</p><figcaption>own</figcaption></figure>\n```\n\n```kpis D\nTime: 6 s\nDate: 2026-12-01\nKept: 95%% -> 83%%\n```\n' >"$s/k.md"
pm=$(node "$H/page.mjs" "$s/k.md" "$s/k.src.html" 2>&1)
check "kit with style or on* unread" "$(grep -c '^UNPARSED kit block' <<<"$pm") $(grep -c -e 'onclick="' -e '<style>p' "$s/k.src.html")" "2 0"
check "kit figure not wrapped twice" "$(grep -o '<figure' "$s/k.src.html" | wc -l)" 2
check "kpis counts one number only"  "$(grep -o 'data-count="[^"]*"' "$s/k.src.html" | tr '\n' ' ')" 'data-count="6" '
printf '# F\nLead.\n\n```flow Five boxes, no arrows\nA\nB\nC\nD\nE\n```\n' >"$s/f.md"; node "$H/page.mjs" "$s/f.md" "$s/f.src.html"
check "arrowless flow fills rows"    "$(grep -o 'at="[0-9]* [0-9]*"' "$s/f.src.html" | tr '\n' ' ')" 'at="1 1" at="2 1" at="3 1" at="4 1" at="1 2" '
for tag in m3-off ds4.1f-off; do node "$H/page.mjs" "$s/f.md" "$s/turn-20261202-010203-42-$tag.src.html"; done
check "one theme per turn" "$(grep -h '^<html' "$s"/turn-20261202-010203-42-*.src.html | sort -u | wc -l)" "1"
printf '# R\nLead [a](file:///tmp/a.md).\n\n- **완료** done it\n- **보류 B** wait\n\n| Step | Time | 상태 |\n|---|---|---|\n| a | 3 s | ✓ |\n| b | 5 s | 실패 |\n| c | 9 s | 진행 |\n\nNote: mind it.\n' >"$s/r.md"; node "$H/page.mjs" "$s/r.md" "$s/r.src.html"
check "markdown parts: link, cards, chips, bars, note" "$(grep -o -e '<a href="file:' -e 'class="case"' -e 'chip [a-z]*' -e '<ve-bars' -e 'class="note"' "$s/r.src.html" | sort | uniq -c | awk '{print $1}' | tr '\n' ' ')" "1 1 2 2 1 1 2 1 "
printf '# S\nL.\n\n1. a\n2. b\n3. c\n\n1. x\n2. y\n' >"$s/st.md"; node "$H/page.mjs" "$s/st.md" "$s/st.src.html"
check "3+ numbered items are steps" "$(grep -o '<ol[^>]*>' "$s/st.src.html" | tr '\n' ' ')" '<ol class="steps"> <ol> '
node "$H/page.mjs" "$H/fixtures/snake.md" "$s/sn.src.html"
check "a long chain snakes into rows" "$(grep -o 'at="[0-9]* [0-9]*"' "$s/sn.src.html" | tr '\n' ' ')" 'at="1 1" at="2 1" at="3 1" at="4 1" at="4 2" at="3 2" at="2 2" '
# a ** inside a code span (a glob) does not pair with a ** outside it (073328-m3: <b> crossed </code>, render refused the page)
printf '# G\nLead.\n\n- kit (`a/**`) is **kept**, **`b` too**.\n' >"$s/g.md"; node "$H/page.mjs" "$s/g.md" "$s/g.src.html"
check "bold never crosses code"      "$(grep -c '<code>a/\*\*</code>) is <b>kept</b>, <b><code>b</code> too</b>' "$s/g.src.html")" 1
# reader's language: Claude Code's "language" setting lands in the system prompt; nothing when it is unset
mkdir -p "$s/cc" "$s/cc0"; echo '{"language":"Klingon"}' >"$s/cc/settings.json"
export CLAUDE_CONFIG_DIR=$s/cc; sid=s11; run lang 'explain the hook flow in the set language' "$long" >/dev/null
a1=$(grep -c "^Reader's language (the user's Claude Code setting): Klingon$" "$t/args")
export CLAUDE_CONFIG_DIR=$s/cc0; sid=s12; run nolang 'explain the hook flow with no setting' "$long" >/dev/null
a0=$(grep -c "^Reader's language" "$t/args"); unset CLAUDE_CONFIG_DIR
check "reader's language from settings" "$a1 $a0" "1 0"
# kit-block guards: style= dropped; svg, ve-flow, an unclosed tag or over 4 KB leave the block unread (code), and the page still renders.
# Renderer-made bars: a colon in the row name and a "+" value draw right and add no UNPARSED. An English first word is no chip.
cat >"$s/v.md" <<'EOF'
# V
Lead.

```kit S
<div class="note" style="color:red"><p>kept</p></div>
```

```kit G
<svg><rect/></svg>
```

```kit F
<ve-flow label="x"><ve-node id="a" at="1 1">A</ve-node></ve-flow>
```

```kit U
<div class="note"><b>open</div>
```

| name | ms |
|---|---|
| a.ts:42 | 5 ms |
| b | +7 ms |
| c | 9 ms |

- **No cache** — plain title
- **완료 정리** — status chip
EOF
{ printf '\n```kit B\n<p>'; head -c 4200 /dev/zero | tr '\0' x; printf '</p>\n```\n'; } >>"$s/v.md"
pm=$(node "$H/page.mjs" "$s/v.md" "$s/v.src.html" 2>&1); r=$(VISUAL_EXPLAINER_WIDTHS=1280 node "$H/../plugins/visual-explainer/kit/render.mjs" "$s/v.src.html" 2>&1)
check "kit style= dropped"           "$(grep -c 'style="color' "$s/v.src.html") $(grep -c '<div class="note"><p>kept' "$s/v.src.html")" "0 1"
check "kit svg/flow/unclosed/4KB unread" "$(grep -c '^UNPARSED kit block: ' <<<"$pm") $(grep -c 'nothing written' <<<"$r")" "4 0"
check "table bars right, no UNPARSED" "$(grep -o '<ve-bar value="[0-9]*"' "$s/v.src.html" | tr '\n' ' ')$(grep -c '^UNPARSED bars' <<<"$pm")" '<ve-bar value="5" <ve-bar value="7" <ve-bar value="9" 0'
check "status chip, English word not" "$(grep -c '>No<' "$s/v.src.html") $(grep -c 'class="chip ok">완료<' "$s/v.src.html")" "0 1"
# a band label drops a leading "band"/"lane" word (models copy format.md's "[band name]"); "[band]" alone has no label
printf '# B\nLead.\n\n```flow Bands\n[band 출처]\nA -> B\n[band]\nC -> D\n[bandwidth]\nE -> F\n```\n' >"$s/b.md"; node "$H/page.mjs" "$s/b.md" "$s/b.src.html"
check "band word not in band labels" "$(grep -o '<ve-region id="b[0-9]*" label="[^"]*"' "$s/b.src.html" | sed 's/.*label=//' | tr '\n' ' ')$(grep -c '<ve-region' "$s/b.src.html")" '"출처" "bandwidth" 2'
# fixtures: every flow shape the renderer once broke renders with no ✗
for f in "$H"/fixtures/*.md; do
  node "$H/page.mjs" "$f" "$s/fx.src.html" 2>/dev/null; r=$(VISUAL_EXPLAINER_WIDTHS=1280 node "$H/../plugins/visual-explainer/kit/render.mjs" "$s/fx.src.html" 2>&1)
  check "fixture $(basename "$f") renders clean" "$(grep -c '✓ Visual check: no problems' <<<"$r")$(grep -c '✗' <<<"$r")" 10
done
[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }



