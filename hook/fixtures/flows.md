# Fixture: flow shapes the renderer once broke
Every block below failed the visual check once; all must render with no ✗.

```compare A [gone] column keeps its colour, and its title is not struck
Old path [gone]
- the pinned build runs first
- nothing updates on start
New path [key]
- the wrapper runs first
- it installs the latest build
```

```bars Seconds per page on one scale; wide labels size their column
Model A: 39 s [key]
Model B: 17 s
モデルC: 55 s
```

| Item | Value |
|---|---|
| pages | 265 |

## Long labels and stacked arrows
```flow A label may hold an arrow; a long label wraps
Parser | reads the reply
Parser -> Layout : Markdown -> kit tags, then the visual check runs on every figure
Layout -> Page : one figure per block
```

```flow Same-way arrows with the same tag stack their labels on one arrow
Reviewer | review-plan.md [key]
Reviewer -> Plan : fix the exception pattern [new]
Reviewer -> Plan : commit the docs before the worktrees [new]
Reviewer -> Plan : correct the baseline numbers [new]
Plan -> Main : docs commit pending
Main -> Worktree : two branches
Worktree -> Reviewer : compare the diffs, pick one
```

```flow Before and after arrows between the same two boxes run side by side
raw.md | 3,238 saved pages
raw.md -> digest : 368 pages over 40,000 characters (11%) [key]
digest -> SUMMARY.md : first part only, no cut marker [gone]
digest -> SUMMARY.md : map-cut:[3,7] marker, five lines [new]
```

## Chains that do not connect
```flow A chain that connects to nothing takes its own rows
v4 | v3 plus one line about lists
v4 -> Model A : score 53, pass [key]
A result -> pass : both spot checks clean [key]
v4 -> Model B : score 36, fail [gone]
B result -> stop : one fails, report, no tuning [key]
stop -> format.md : back to v2
v4 -> archive : kept [new]
```

```flow Lines that start with an arrow go on from the last box
Parser | bands become regions
Kit | sub lines wrap
-> re-render from Markdown : no model call
-> 0 errors in 16 pages [key]
-> score 36→40, 43→53 [key]
```

```flow A box declared before the arrow into it
Review | code and logs [key]
Old proposals -> Review
Review -> Dropped 4 : 1·2·3·5 [gone]
Review -> Kept 3 : 6 > 7 > 4
Review -> New 3 : A·B·C [new]
```

## Long text in boxes and beside arrows
```flow Sub lines break after a middle dot or a parenthesis
Proposals | 7 ideas
Proposals -> Dropped 4 | 2(already there)·3(invalid)·5(false alarm)·1(low value) [gone]
Proposals -> Kept 3 | 6(PDF) > 7(noise@9) > 4(date)
Proposals -> New 3 | A(cut at 40k)·B(search)·C(sources) [new]
```

```flow A long top-down chain keeps its labels clear of the next column
worktree page.mjs | moves to hook/ [new]
moves to hook/ -> README-DOWNSTREAM : one ledger row per kit change (upstream PR candidates)
explain.sh -> test.sh : new call plus fixtures
test.sh -> shadow run : one day of real turns, errors, seconds and kept
shadow run -> user decision : switch and lineup [key]
user decision -> journal restart : docs updated
```

```flow Code keeps its arrows and bars as text
Parser | `A -> B | sub` at either end
Parser -> Kit : `x : y` stays text
```

```flow A bold title beside an arrow end
Test v4 | round 17
Test v4 -> GEMINI (MG4) : score 53 (93%), pass
Test v4 -> DEEPSEEK (MD4) : score 36 (64%), fail [gone]
DEEPSEEK (MD4) -> Revert to v2 : format.md [key]
```

```flow Wide text: a band label wider than its band
[現在の構造 (before)]
ワーカー | 例外が発生 [key]
ワーカー -> 呼び出し側 : ExceptionGroupで包む [gone]
[計画で固定したパターン (after)]
ワーカー | 例外を捕まえて保管 [new]
ワーカー -> 呼び出し側 : ブロックの外で再送出 [new]
```
