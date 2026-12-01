# README-DOWNSTREAM: fork upkeep

`visual-explainer-hook` = upstream [nicobailon/visual-explainer](https://github.com/nicobailon/visual-explainer) + a small stack of our commits on top.
This file is the ledger an agent reads before an upgrade: what is ours, what we changed upstream and **why**, and how to rebase.

Remotes: `origin` = github.com/nicezic/visual-explainer-hook, `upstream` = nicobailon/visual-explainer (push disabled).
Branches: `main` = ours (upstream + our stack, the fork's default branch). `upstream-main` = a mirror of upstream's `main`: never commit to it, only fast-forward.
`git log --oneline upstream-main..main` lists exactly our commits. Branch upstream PRs (e.g. the `.ve-n` centring doc) from `upstream-main`, never from `main`.
`git config rerere.enabled true` is set, so a conflict resolved once is replayed on later rebases.

## Downstream-only (never conflicts)

| Path | What |
|---|---|
| `hook/` | The Claude Code Stop hook and its docs (`hook/README.md`, `hook/HISTORY.md`). |
| `README-DOWNSTREAM.md`, `CLAUDE.md` | This ledger and the agent entry point (upstream has neither). |
| `README.md` top block | Between `<!-- downstream:start -->` and `<!-- downstream:end -->`; may conflict only if upstream edits its first lines. |

## Upstream lines we changed (re-apply the INTENT if a rebase conflicts)

| File | Intent | Why |
|---|---|---|
| `plugins/visual-explainer/SKILL.md` (figure table "Architecture…" row, and the paragraph after the table); `references/diagrams.md` (line 3) | Auto-layout figures come first, defined in that paragraph: the renderer or the browser places them (`<ve-flow>`, `<ve-bars>` / `<ve-waffle>` / `<ve-stack>`, `.kpis`, `.ve-table`, CSS grid), so no coordinates are written. Hand-drawn SVG only when truly needed. Replaces upstream's "Hand-drawn SVG is the default; never bend a figure to fit a tag" (#119). | Efficiency: auto-layout costs fewer tokens, less context and less time, and every failed render check repeats that cost. Weak explainer models (MiniMax-M3) misplace hand-drawn labels. |
| `plugins/visual-explainer/kit/flow.mjs` (the `const min` line and the 3 lines after it), `scripts/check-figures.mjs` (last 4 assertions) | On a page, a `<ve-flow>` whose drawing needs more than 984 px to keep labels at 12 px (5 boxes in a row, or 4 with a long label beside a vertical arrow) warns: keep at most 4 columns, for example top-down. The layout stays as written. | At 1280 px, 10 flow frames on 120 M3 pages had 5+ boxes in a row and scrolled sideways with no warning. Offered upstream as **PR #147** (branch `fix/flow-fits-page`); its first version (turn top-down, span a page grid's row) was dropped in review: arrows could hide behind boxes, label checks judged gaps the author never wrote, and existing pages changed. |
| `plugins/visual-explainer/kit/flow.mjs` (the `cells` helper after `const CH`, and the 2-line box-text loop in the node loop), `references/kit.md` (the box-text sentence after "Arrow labels about 12 characters at most."), `scripts/check-figures.mjs` (the box-text block after the figure-numbering asserts) | A `<ve-flow>` box title longer than about 14 characters, or a `sub` line longer than about 16 (a CJK character counts as two), warns with its line. The drawing stays as written. | Box text wider than the box caused 63% of the `✗` lines inside `<ve-flow>` across 1,151 hook pages. Offered upstream as **PR #149** (branch `fix/flow-box-text`), with the data in issue #148; delete this row when it merges. |
| `plugins/visual-explainer/kit/flow.mjs` (the `under` and `fanned` helpers before `const pairs`, the `segs`/`lw` assignments, the turn choice, the Z route and the page-only hop in the arrow branches, the `top` lane in `y0`, the "runs under box" warning, the label room from its own leg, `cells` in the vertical-label span), `scripts/check-figures.mjs` (the route asserts) | An arrow avoids boxes: a turning one takes the other turn, or else crosses in an empty column gap (Z); on a page a straight one hops over its row; it warns when every way is blocked. A box with 2+ labeled arrows out puts each label on its arrow's last leg. | Replaying 40 hook turns on DeepSeek V4.1 Flash: flow drawings with a `✗` or an arrow under a box fell from 19/39 to 2/39 (thinking high) and 35/39 to 5/39 (thinking off) with no doc change; DeepSeek's first-written live pages 43/124 → 5/124. An unlabeled arrow under a box reads wrong and passed the visual check. To be offered upstream as PR A (answers issue #148 Q1). |
| `plugins/visual-explainer/kit/flow.mjs` (the `squeeze` on an arrow label, and the `textLength` on box titles and sub lines), `scripts/check-figures.mjs` (the squeeze asserts, and "up to the squeeze below" in the box-text comment) | Text up to 1.25x its room is squeezed to fit (the warning stays); longer text draws as written, so the visual check reports it. | On top of the routing, broken pages at thinking high 11/114 → 4/114 (drafter's split measurement). Narrows PR #149's "the drawing stays as written" to text past 1.25x: say so in its PR B. |
| `plugins/visual-explainer/kit/tags.mjs` (the `cells` import and the `<ve-stack>` label width), `kit/flow.mjs` (`export` on `cells`), `scripts/check-figures.mjs` (the stack assert) | A `<ve-stack>` label is kept inside the drawing by its real width; a CJK character takes two. | Hangul labels on a narrow last segment ran past the drawing's edge (4 of 166 DeepSeek pages, and a kind Gemini shared). To be offered upstream as PR C. |

`.ve-n` x-centring is upstream's now: **PR #136 landed as upstream `83d33cf`**, so its `kit.md` row is dropped here and never re-applied.

The figure row above was offered as **PR #137 and merged narrower**: `<ve-flow>` for plain box-and-arrow flows only (`a148a62`). The maintainer kept hand-drawn SVG the default where `<ve-flow>` can't draw ("stronger models do well there", 2026-11-25) and left `references/diagrams.md` unchanged, so the auto-layout-first wording stays downstream.

When an upstream PR candidate lands upstream, drop our line during the rebase and remove its row here.

## Upgrade (rebase) procedure

1. `git fetch upstream && git branch -f upstream-main upstream/main && git rebase upstream-main main`
2. On a conflict in an upstream file: take upstream's new text, then re-apply the **intent** from the table above in the fewest words. Never keep a stale copy of their old sentence.
3. `hook/test.sh` must print `all passed`. Render one page through the visual check: `node plugins/visual-explainer/kit/render.mjs <some>.src.html`.
4. Restart the live explainer journals, because the preloaded VE docs changed: `hook/HISTORY.md` mistake 4.
5. Update this table, then `git push origin upstream-main && git push --force-with-lease origin main`.

## Setup on a new machine

- Repo root: `pnpm install -D --config.auto-install-peers=false --config.lockfile=false` (playwright-core only, for render's visual check), then `pnpm exec playwright-core install chromium-headless-shell`.
- Point the Claude Code `Stop` hook at `hook/explain.sh`. Data dir: `${XDG_STATE_HOME:-~/.local/state}/visual-explainer-hook`; pages: `$VISUAL_EXPLAINER_OUTPUT_DIR` (default `~/.agents/diagrams`), set in the settings `env`.
- Runtime data holds conversation logs: keep it outside this public repo.