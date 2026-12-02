# Page format

~~~
# The headline: the main point as a short claim
The lead: one sentence a reader can stop after.

```flow Caption: the one-sentence claim this figure shows
...
```

```kpis The numbers that matter
...
```

## A section heading that states its takeaway
Paragraphs, lists, Markdown tables, `code`, **one key phrase**, code fences.
~~~

Figures are fenced blocks; the text after the block's name is its caption. Open the page with the figure of
the main point. Use flow for causes and paths, compare for before/after
or options, bars for numbers on one scale, kpis for 2-4 key numbers, a Markdown table for rows of facts.

## flow: boxes and arrows, laid out left to right in the order written
~~~
```flow A cache miss costs a database read
API | user-service [key]
API -> Redis : get key
API -> Postgres : miss, 9 ms [key]
```
~~~
- `A -> B : label` is an arrow; the label (a verb or a number) is optional.
- A box is its name: the same name is the same box. `Name | sub line` gives a box a second line.
- Tags end a line: [key] the part that matters, [new] added this turn, [gone] removed or blocked.
- A line [band name] (or [lane]) starts a new band of rows below; names restart in each band, so before and
  after bands can reuse them.
- Box names are names, not sentences (a long path goes in the prose). At most about 10 boxes.
- Every box has an arrow. Items with no arrows between them are a list or a table; before/after is a compare.

## compare: columns side by side
~~~
```compare Moving pnpm's bin to the end of PATH runs the new build
Before [gone]
- `~/.local/share/pnpm/dsh` is found first
- the old wrapper runs
After [key]
- `/usr/local/bin/dsh` is found first
```
~~~
A line that does not start with "- " starts a column and is its title; "- " lines are its items.

## bars: numbers on one scale from zero
~~~
```bars Gemini high writes a page in about half the time
Gemini high: 45 s [key]
DeepSeek high: 83 s
```
~~~
`label: value unit`, the same unit on every row.

## kpis: 2-4 key numbers as cards
~~~
```kpis The numbers that decide it
Page time: 6 s [key]
Errors: 0
Facts kept: 97 %
```
~~~
`label: value unit`; the value may also be a word.

## kit: only when no block can show it
Prefer the blocks above: flow, compare, bars, or a Markdown table. They are laid out for you and cannot break.
Only for what none of them can show (cards, steps, stacks, waffles, ...), write the kit part from the
kit reference (read {KIT} first) inside a ```kit fence with its caption, e.g. ```kit Three numbers decide it. No <style>, no <script>,
and boxes and arrows always go in a flow block, never hand-written.
