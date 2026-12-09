#!/usr/bin/env bash
# Claude Code Stop hook (POC, see README.md): append this turn to its session's append-only log, then let
# a pi explainer (model at the bottom) turn the latest entry into a visual-explainer page or SKIP.
# The log stays append-only (explainer output is never added back except a one-line page marker).
set -uo pipefail
H=$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")   # this repo's hook/
# Runtime data (session logs, run files) lives OUTSIDE the repo: git clean or a push never touches it.
D=${XDG_STATE_HOME:-$HOME/.local/state}/visual-explainer-hook   # never under the pages: a /tmp output dir would drop the models file and the logs
OUT=${VISUAL_EXPLAINER_OUTPUT_DIR:-$HOME/.agents/diagrams}   # pages: upstream's output variable and default
VE=$H/../plugins/visual-explainer   # this fork's VE, whose docs put auto-layout figures first
export VISUAL_EXPLAINER_WIDTHS=1280   # pages open on the desktop: no 390px phone pass in the visual check (HISTORY decision 19)

# Linux and macOS (HISTORY decision 36): macOS has no setsid, flock, xdg-open or `date -I`; perl (in its base system)
# stands in for the first two, `open` for xdg-open.
detach() { if command -v setsid >/dev/null; then setsid -f "$@"; else   # new session, so session exit does not kill us
  perl -MPOSIX=setsid -e 'fork and exit; setsid; exec { $ARGV[0] } @ARGV or die "exec $ARGV[0]: $!\n"' -- "$@"; fi; }
locked() { if command -v flock >/dev/null; then flock "$@"; else   # locked <lockfile> cmd...; $^F keeps the lock fd across exec
  perl -MFcntl=:flock -e '$^F = 255; open my $l, ">>", shift or die "$!\n"; flock $l, LOCK_EX or die "$!\n"; exec { $ARGV[0] } @ARGV or die "$!\n"' -- "$@"; fi; }   # exec {…}: never via sh
now() { date +%FT%T%z | sed -E 's/([0-9]{2})$/:\1/'; }   # = GNU `date -Is`
opener=xdg-open; [ "$(uname)" = Darwin ] && opener=open   # xdg-open: Linux (on WSL the wslview wrapper); Linux `open` is openvt

# Foreground: grab the hook JSON and detach, so Claude never waits and session exit does not kill us.
if [ -z "${EXPLAIN_BG:-}" ]; then
  mkdir -p "$D" "$OUT"
  f=$(mktemp "$D/in.XXXXXX"); cat >"$f"
  EXPLAIN_BG=1 detach "$0" "$f" >>"$D/run.log" 2>&1 </dev/null
  exit 0
fi

in=$1; trap 'rm -f "$in"' EXIT
reply=$(jq -r '.last_assistant_message // ""' "$in")
cwd=$(jq -r '.cwd // ""' "$in")
# One log per Claude session, so other sessions (concurrent or earlier) never leak into this one's ctx.
sid=$(jq -r '.session_id // ""' "$in"); sid=${sid//[^A-Za-z0-9_-]/_}   # sanitized: it becomes a file name
L="$D/logs/${sid:-nosession}.md"; mkdir -p "$D/logs"
# This turn's input: the last real user prompt (string, or text blocks without tool_result)
# plus messages typed mid-turn, which the transcript stores as queued_command attachments.
# A compact summary is a non-meta user message too; skip it, or a mid-turn auto-compact would pose as the prompt.
# Stream out the lines that can hold the prompt first: slurping a 94 MB transcript took 2 s and 276 MB per turn.
prompt=$(jq -c 'select((.type=="user" and (.isMeta|not) and (.isCompactSummary|not) and (.message.content | type=="string" or any(.[]?; .type=="text"))) or (.type=="attachment" and .attachment.type=="queued_command"))' "$(jq -r .transcript_path "$in")" | jq -rs '[.[] |
    if .type=="user" and (.isMeta|not) and (.isCompactSummary|not) then .message.content
      | (if type=="string" then . else ([.[]? | select(.type=="text") | .text] | join("\n")) end)
      | select(length>0) | {p: .}
    elif .type=="attachment" and .attachment.type=="queued_command" then {q: (.attachment.prompt | tostring)}
    else empty end]
  | (map(has("p")) | rindex(true)) as $i
  | if $i == null then "" else [.[$i:][] | .p // "(added mid-turn) \(.q)"] | join("\n\n") end')

# Stage 1 (free): stray Enter, slash command. No reply-length rule: whether a turn deserves a page is left
# to the model (SKIP).
[ ${#prompt} -lt 5 ] && exit 0
case "$prompt" in "<command-"*|/*) exit 0 ;; esac

# shortcut: regex masking only catches common key shapes; upgrade to a real scanner (gitleaks) if turns carry secrets.
mask() { sed -E 's/sk-[A-Za-z0-9_-]{16,}/sk-***/g; s/(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/gh_***/g;
  s/xox[abposr]-[A-Za-z0-9-]{10,}/xox-***/g; s/AKIA[0-9A-Z]{16}/AKIA***/g; s/AIza[0-9A-Za-z_-]{30,}/AIza***/g;
  s/[A-Za-z0-9+\/]{40,}={0,2}/[redacted]/g'; }

id="turn-$(date +%Y%m%d-%H%M%S)-$$"
append() { locked "$D/.lock" sh -c 'cat >>"$1"; wc -l <"$1" | tr -d " "' sh "$L"; }   # prints the log's new last line number (BSD wc pads it)
# Parent compacted (manual or auto, maybe mid-turn): copy its newest summary into the log once, before this
# turn's entry, so ctx below can start where the parent's own context now starts.
cs=$(jq -c 'select(.isCompactSummary == true and .uuid) | {u: .uuid, t: (.message.content
  | if type == "string" then . else ([.[]? | select(.type == "text") | .text] | join("\n")) end)}' \
  "$(jq -r .transcript_path "$in")" | tail -1)
if [ -n "$cs" ] && ! grep -qxF "## compact $(jq -r .u <<<"$cs")" "$L" 2>/dev/null; then
  printf '\n## compact %s\n%s\n' "$(jq -r .u <<<"$cs")" "$(jq -r .t <<<"$cs" | mask)" | append >/dev/null; fi
end=$(printf '\n## %s · %s\n### user\n%s\n### claude\n%s\n' "$id" "$cwd" "$(mask <<<"$prompt")" "$(mask <<<"$reply")" | append)

# Rules (contract.md) REPLACE pi's own coding-assistant prompt, whose "inspect files" role and pi-doc pointers made
# explainers wander; --no-skills drops pi's skill list. VE docs follow, each in <doc path=...>. All static, so the prefix
# stays cache-friendly. Tools: write only (edit in the repair round); a doc is preloaded only if it helps write one page
# with the kit, so diagrams, slides, video, plans, machines, themes and extras are out (HISTORY decisions 24, 26).
# pi profile: the hook's own agent dir (models.json fetches keys from creds per request) and no extensions, so nothing
# the user adds to ~/.pi/agent (packages, extensions, settings) reaches the explainer (HISTORY decision 25).
sys=(--no-extensions --system-prompt "$(cat "$H/contract.md")" --no-skills)
for doc in SKILL.md references/{style-guide,kit,motion}.md; do
  sys+=(--append-system-prompt "$(printf '<doc path="%s">\n%s\n</doc>' "$VE/$doc" "$(cat "$VE/$doc")")"); done
# The explainer runs in a box (Linux: bwrap; macOS: sandbox-exec): only its run files (runs/) and the page dir keep what it writes; the rest
# of the data dir, ~/.pi and /tmp take writes in a throwaway layer (pi needs its lock files), so a line injected into
# the models file, a runner or a pi extension never survives the run. A model once rewrote repo docs (M3, 2026-12-02).
mkdir -p "$D/runs" "$OUT" "$HOME/.pi"
if command -v bwrap >/dev/null; then
  box=(bwrap --ro-bind / / --tmpfs /tmp --bind "$OUT" "$OUT" --overlay-src "$D" --tmp-overlay "$D" --bind "$D/runs" "$D/runs"
    --overlay-src "$HOME/.pi" --tmp-overlay "$HOME/.pi" --dev /dev --proc /proc --)
elif command -v sandbox-exec >/dev/null; then
  # macOS has no overlay: every write is denied but those to runs/, the page dir and a scratch dir per pi call, which is
  # TMPDIR and holds a throwaway copy of the pi profile (pi writes lock files there); see explain(). The data dir and
  # ~/.pi stay denied even inside a page dir that holds them (the last matching rule wins), and no tty is writable (the
  # run has none; open terminals would take escape codes). The profile matches real paths (/tmp is /private/tmp).
  box=(sandbox-exec -p '(version 1) (allow default) (deny file-write*)
    (allow file-write* (subpath (param "OUT")) (subpath (param "RUNS")) (subpath (param "TMP"))
      (literal "/dev/null") (regex #"^/dev/fd/"))
    (deny file-write* (subpath (param "D")) (subpath (param "PI")))
    (allow file-write* (subpath (param "RUNS")))'
    -D "OUT=$(readlink -f "$OUT")" -D "RUNS=$(readlink -f "$D/runs")" -D "D=$(readlink -f "$D")" -D "PI=$(readlink -f "$HOME/.pi")")
else echo "$(now) ERROR no sandbox (bwrap or sandbox-exec): explainer skipped (fail closed)" >>"$D/run.log"; exit 0; fi
# Last, after 36 KB of English docs: with no such line DeepSeek and M3 wrote English pages for a Korean log (2026-12-02).
sys+=(--append-system-prompt "Write the page in the language of the agent's replies in the log, even though these instructions are in English.")

cd "$D" || exit 1   # fixed cwd: pi puts cwd in the system prompt
# The explainer's context mirrors the parent's: one segment per session, from the session start or the parent's
# latest compact summary, no size cap (user's call; the parent compacts before its window fills).
c=$(grep -nE '^## compact [0-9a-f-]{36}$' "$L" | tail -1)   # "<line>:## compact <uuid>", empty before any compact
first=${c%%:*}

# explain <tag> <model> [runner...]: one explainer run; page and run file are named <id>-<tag>.
# No bash tool: log text is untrusted input, so the explainer cannot run anything; this script renders.
explain() {
  local tag=$1 model=$2; shift 2
  local page="$id-$tag" J="$D/runs/$id-$tag.jsonl" res agent=$D/pi-agent tmp= jail=("${box[@]}")
  if [ "${box[0]}" = sandbox-exec ]; then   # macOS: a scratch dir stands in for bwrap's throwaway layers
    # A template: BSD mktemp -d alone ignores TMPDIR. Removed at the end of explain(); the trap only covers a kill (bash
    # does not fire an EXIT trap set in a job started from `a || f &`, nor in any job on bash 3.2).
    tmp=$(readlink -f "$(mktemp -d "${TMPDIR:-/tmp}/ve-box.XXXXXX")"); agent=$tmp/pi-agent; jail=(env TMPDIR="$tmp" "${box[@]}" -D "TMP=$tmp")
    trap "rm -rf '$tmp'; exit 1" HUP INT TERM; fi   # it may hold keys: never leave it
  # A fresh profile copy before each pi call, as bwrap gives each call a fresh layer: a first call must not plant a
  # `!command` key in models.json for the repair call to run. -L: a copy, not the shared catalog.
  fresh() { [ -z "$tmp" ] || { rm -rf "$tmp" && mkdir -m 700 "$tmp" && cp -RL "$D/pi-agent" "$tmp/"; }; }
  fresh
  # Stateless: every run is a fresh pi session (this run's file, which status.sh and stats.sh read) holding the whole
  # segment of the log, so the explainer never sees its own earlier page sources. It copied them (ds4.1f-off drew
  # hand-made SVG on 90% of pages after one, 8% after none), and they grew each request to ~160k tokens (now ~43k).
  # The provider's prefix cache still hits: the log is append-only, so the previous request is a prefix of this one
  # up to the varying lines at the end (HISTORY decision 28, which replaced the per-segment journal of decision 5).
  # pi needs a session header to open the file; one fixed id for every run (MiniMax is not sent its id).
  printf '{"type":"session","version":3,"id":"00000000-0000-7000-8000-0000000e0e0e","timestamp":"%s","cwd":"%s"}\n' \
    "$(date -u +%FT%T.000Z)" "$D" >"$J"
  # The varying part (entry id, page path) goes LAST, after the log lines. What to do with them is in contract.md.
  # The format below is single-quoted: an apostrophe in its text breaks the live hook.
  res=$(printf '<log>\n%s\n</log>\n\nEntry: ## %s\nPage source: %s\n' \
      "$(sed -n "${first:-1},${end}p" "$L")" "$id" "$OUT/$page.src.html" \
    | "${jail[@]}" "$@" pi -p --model "$model" --tools write --no-context-files --agent-dir "$agent" "${sys[@]}" --session "$J" 2>&1 | tail -1)
  # pi runs a level the provider hides as the next one up, silently (HISTORY mistake 13): log it, never trust the suffix
  local want=${model##*:} got; [ "$want" = "$model" ] && want=
  got=$(jq -r 'select(.type=="thinking_level_change") | .thinkingLevel' "$J" 2>/dev/null | tail -1)
  [ -n "$want" ] && [ -n "$got" ] && [ "$want" != "$got" ] && echo "ERROR thinking $want ran as $got: $page"
  # first_cacheRead ≈ the previous run's whole request on step 1 means the cross-turn cache hit.
  jq -sc --arg id "$page" '[.[] | select(.type=="message" and .message.role=="assistant") | .message.usage]
    | {id: $id, steps: length, first_cacheRead: .[0].cacheRead, first_input: .[0].input,
       input: (map(.input) | add), cacheRead: (map(.cacheRead) | add), output: (map(.output) | add)}' "$J" >>"$D/usage.log"
  if [ -f "$OUT/$page.src.html" ]; then
    # No --open here: render opens even a page that failed its visual check, so a repaired page opened twice.
    out=$(node "$VE/kit/render.mjs" "$OUT/$page.src.html" --no-models 2>&1); ok=$?
    # A malformed kit link (e.g. data-ve-kit">) renders "as given": no kit CSS, no visual check, exit 0. Repair it too.
    # A skipped check (no playwright, no browser) is no pass (HISTORY mistake 6); the explainer cannot fix it, so log it.
    grep -q 'Visual check skipped' <<<"$out" && echo "ERROR visual check skipped: $page"
    grep -q 'no kit marker' <<<"$out" && { ok=1; out+=$'\n✗ no kit marker: <head> needs exactly <link rel="stylesheet" href="kit.css" data-ve-kit>'; }
    # An arrow under a box reads as passing through it, and the visual check passes it: repair it too (kit ⚠ "runs under box").
    grep -q 'runs under box' <<<"$out" && ok=1
    [ "$ok" = 0 ] || {
      echo "first render (sent back for repair):"; grep -E '✗|runs under box' <<<"$out"   # problem lines only, to measure the repair
      # One repair round: with no bash the explainer never sees render errors, so pass them back in the same session,
      # minus the "Look at: <sheet>" line: the docs say to view the sheet, and reading the PNG costs a step and tokens.
      # edit lets a small fix skip rewriting the whole page (HISTORY decision 19).
      printf 'The script checked the page at %s and found these problems:\n%s\nFix every problem listed above: edit those parts of the file, or write it whole. The script renders and checks it again. Then reply: done\n' \
          "$OUT/$page.src.html" "$(grep -v 'Look at:' <<<"$out")" \
        | { fresh; "${jail[@]}" "$@" pi -p --model "$model" --tools write,edit --no-context-files --agent-dir "$agent" "${sys[@]}" --session "$J" >/dev/null 2>&1; }
      out=$(node "$VE/kit/render.mjs" "$OUT/$page.src.html" --no-models 2>&1); }
    echo "$out"
    # Detached, as render's own --open does. Only the models file's first line opens its page; the other lines still
    # run and log (data collection).
    [ "$tag" = "$show_tag" ] && [ -f "$OUT/$page.html" ] && detach "$opener" "$OUT/$page.html" >/dev/null 2>&1
  fi
  # The log is in $L already: keep its line range here, not a copy, or run files grow with the square of the turns.
  jq -c --arg r "<log> lines ${first:-1}-$end of $L </log>" 'if .type=="message" and .message.role=="user" and (.message.content[0].text // "" | startswith("<log>"))
    then .message.content[0].text |= ($r + (split("</log>") | last)) else . end' "$J" >"$J.tmp" && mv "$J.tmp" "$J"
  echo "$(now) $page ${res:-<no reply>}"
  # The script names the page (its id and the page's first <h1>), so the reply's wording never decides what is counted.
  [ -f "$OUT/$page.html" ] && printf '→ page: %s.html | %s\n' "$page" "$(grep -o '<h1[^>]*>[^<]*' "$OUT/$page.src.html" | head -1 | sed 's/<h1[^>]*>//')" | append >/dev/null
  [ -z "$tmp" ] || rm -rf "$tmp"
}

# Models to run: $D/models, one `<tag> <model> [runner...]` per line, # comments (README "Models").
# No file = ds4.1f-off (user's call, 2026-12-04): DeepSeek with thinking really off (pi-agent maps off to none, HISTORY mistake 13).
if [ -f "$D/models" ]; then
  show_tag=$(awk '!/^[[:space:]]*#/ && NF {print $1; exit}' "$D/models")   # first line's page is the one that opens
  # shortcut: runner is split on spaces (no quoting), enough for a script path such as hook/agy.sh
  while read -r tag model runner || [ -n "$tag" ]; do   # || : keep a last line that has no newline
    runner=${runner%%#*}   # an end-of-line comment is not part of the runner
    [[ -z $tag || $tag == \#* ]] || explain "$tag" "$model" $runner </dev/null &
  done <"$D/models"
else
  show_tag=ds4.1f-off
  explain ds4.1f-off qwen-token-plan/deepseek-v4.1-flash-1017:off &
fi
wait
exit 0
