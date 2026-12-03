#!/usr/bin/env bash
# Per-model scoreboard from the run journals: pages / SKIP / failed, repair rounds and their cause, time to a page, reads.
# Args: [since] [until] as YYYYMMDD-HHMMSS (default since: start of the system-prompt setup).
# Periods: write-only 20261114-024100 .. 20261114-042300, read+write from 20261114-042300.
D=${XDG_STATE_HOME:-$HOME/.local/state}/visual-explainer-hook since=${1:-20261114-024100} until=${2:-}
# A page counts by the hook's own "→ page: <page>.html | <title>" marker in its session log, written only when the .html
# was there: the page file itself expires (/tmp keeps a day), and the repair round replies "done", not the page line.
# Strict on purpose (a page name, then ".html | "): text that quotes the marker, or a bare path, does not match.
declare -A pg=(); while read -r p; do pg[$p]=1; done < <(grep -h '^→ page: ' "$D"/logs/*.md \
  | sed -n '/^→ page: .*\.html | /{s/^→ page: //; s/\.html |.*//; s#.*/##; p}' | grep -xE 'turn-[0-9]{8}-[0-9]{6}-[0-9]+-[^ ]+' | sort -u)
for j in "$D"/runs/turn-*.jsonl; do
  id=$(basename "$j" .jsonl); t=${id#turn-}; [[ "${t:0:15}" < "$since" ]] && continue
  [[ -n "$until" && ! "${t:0:15}" < "$until" ]] && continue
  tag=${id#turn-*-*-*-}; [[ $tag == turn-* ]] && tag=terra   # the tag is all after turn-<date>-<time>-<pid>- (it may hold "-"); the first runs had none and were all terra
  jq -sc --arg tag "$tag" --argjson page "$([ -n "${pg[$id]-}" ] && echo true || echo false)" 'def t: sub("\\.[0-9]+Z$"; "Z") | fromdate;
    def rtext: [.content[]? | select(.type=="text") | .text] | join("");
    # one cause per repair message, in this order: no kit marker, arrow under a box, nothing written, any other ✗
    def cause: if test("no kit marker") then "kit" elif test("runs under box") then "under"
      elif test("nothing written") or test("(?m)^Error:") then "nowrite" elif test("✗") then "x" else empty end;
    [.[] | select(.type=="message") | .message] as $msgs | [$msgs[] | select(.role=="assistant")] as $m
    | (($m[-1].content // []) | map(select(.type=="text") | .text) | join("") | gsub("^\\s+|\\s+$"; "")) as $reply
    | {tag: $tag, sec: ((.[-1].timestamp | t) - (.[0].timestamp | t)), steps: ($m | length),
       reads: ([$m[] | .content[]? | select(.type=="toolCall" and .name=="read")] | length),
       cause: ([$msgs[] | select(.role=="user") | rtext | select(startswith("The script checked the page at"))]   # the repair message of this run; a log quoting it is not a user message
               | map(cause) | group_by(.) | map({(.[0]): length}) | add // {}),
       repaired: (([$msgs[] | select(.role=="user") | rtext | select(test("^(Render failed|The script checked the page)"))] | length) > 0),
       r: (if $page then "page"
           elif ($m | length) == 0 or ($m[-1].stopReason // "") == "toolUse" then "running"
           elif $reply == "SKIP" then "skip" else "fail" end)}' "$j"
done | jq -rs 'def avg(f): if length > 0 then (map(f)|add/length*10|round/10) else "-" end;
  ["model","runs","page","skip","fail","repaired","kit","under","x","nowrite","other","page_avg_s","page_min_s","page_max_s","steps_avg","reads_avg","running"],
  (group_by(.tag)[] | . as $all | map(select(.r != "running")) as $d | [$d[] | select(.r=="page")] as $p
   | [$all[0].tag, ($d|length), ($p|length), ([$d[]|select(.r=="skip")]|length), ([$d[]|select(.r=="fail")]|length),
      ([$d[]|select(.repaired)]|length), ($d|map(.cause.kit // 0)|add // 0), ($d|map(.cause.under // 0)|add // 0),
      ($d|map(.cause.x // 0)|add // 0), ($d|map(.cause.nowrite // 0)|add // 0),
      # repaired messages no cause pattern matched (older repair wording), so nothing hides
      (([$d[]|select(.repaired)]|length) - ($d|map(.cause.kit // 0)|add // 0) - ($d|map(.cause.under // 0)|add // 0)
        - ($d|map(.cause.x // 0)|add // 0) - ($d|map(.cause.nowrite // 0)|add // 0)),
      ($p|avg(.sec)|if type=="number" then round else . end),
      ($p|map(.sec)|min // "-"), ($p|map(.sec)|max // "-"),
      ($d|avg(.steps)), ($d|avg(.reads)), (($all|length) - ($d|length))])
  | @tsv' | column -t
