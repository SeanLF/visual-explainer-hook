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
check "no VE docs preloaded"        "$(grep -c "^<doc path=" "$t/args")" 0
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
# fixtures: every flow shape the renderer once broke renders with no ✗
for f in "$H"/fixtures/*.md; do
  node "$H/page.mjs" "$f" "$s/fx.src.html" 2>/dev/null; r=$(VISUAL_EXPLAINER_WIDTHS=1280 node "$H/../plugins/visual-explainer/kit/render.mjs" "$s/fx.src.html" 2>&1)
  check "fixture $(basename "$f") renders clean" "$(grep -c '✓ Visual check: no problems' <<<"$r")$(grep -c '✗' <<<"$r")" 10
done
[ "$fails" -eq 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }
