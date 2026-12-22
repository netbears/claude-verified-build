# Changelog

## v2.2.1 — 2026-12-22

- **The header of `/verified-build` is valid YAML again.** Since v2.1.0 its description held a colon
  followed by a space, so GitHub showed an error above the page. Claude Code reads such a header
  anyway, so the skill itself worked. A test now holds the three headers to plain YAML.

## v2.2.0 — 2026-12-22

**Several runs can work side by side from one session, each in its own git worktree.** A workflow
agent has no folder of its own: it starts wherever the session stands at that moment. So a second
run shared its checkout with the first, and a session that moved took its agents along: in 4 of
122 past runs some agents started in another folder than the first ones.

- **New argument `workdir`**: the absolute path of the checkout a run works in. It stands in front of
  every agent's prompt, fallbacks included, with what two builds on one machine can take from each
  other (the shared stash, ports, processes, temporary files). Without it no prompt mentions a folder.
- **Recon proves it.** `recon.toplevel` is new, and with `workdir` it has to be that folder to the
  letter, or the run stops at `stage:'recon'`. A path that is not absolute is refused before the probe.
- **The defect hunt looks for strays**, with `workdir` or without: a commit a report names that is
  not on the branch, and a commit on the branch that nobody names.
- **Absolute paths count as the files they are.** An agent that reported `/work/app/src/a.js` used to
  miss a collision with a declared `src/a.js`, and two findings on one file went to two patchers.
- **`workdir` is in the result**, in every pause too, and `diff_command` works from any folder.
- **New guide, `skills/verified-build/parallel-runs.md`**, for the orchestrator of either skill: when a
  second run is worth it, separate databases and ports, numbers both would claim, where the session
  stands, pauses and resumes, merging one at a time, and the review of the two together that no run
  makes. `install.sh` copies five files now.

Tried with real agents on the implementer's prompt: two at once in sibling worktrees of one repo, every
command and commit in the right one. No whole run has been measured with `workdir` yet.

Upgrading: the recon and defect-hunt prompts changed, so a paused v2.1.0 run has to be resumed from its
own script, as always. Sessions need no restart for `workdir`; the worker agent's own reminder of it
is read at the next start.

## v2.1.0 — 2026-12-22

**The run picks its own models and effort, stage by stage and slice by slice.** Agents rate the
work; a fixed table turns a rating into a model and an effort. Nothing has to be chosen before a
run, everything can still be pinned, and `auto:false` is v2.0.0's routing.

Why ratings: 681 slices of 107 past runs were rated blind, from their text alone. Serious
findings per slice at the first review came out at 0.02 / 0.12 / 0.20 / 0.61 for the four levels,
while file counts, directories and topic words predicted next to nothing. Findings of the plan
review add to that (0.10 per slice without any, 0.95 with three or more). The stakes of the same
runs, rated blind: 7 low, 63 normal, 37 high, with 1.0 / 1.1 / 2.05 findings per run. None of
this shows that a stronger setting puts it right: every past implementer was a Sonnet at `high`.

- **Four levels per slice** (`risk`: `routine`, `standard`, `hard`, `critical`; missing = hard),
  with `risk_why`. Sonnet medium, Opus medium, Opus high, Opus xhigh. The plan writer rates, the
  plan reviewer can raise, and its folded critical or major findings raise a task by one level
  (one or two of them) or two (three or more). Document findings carry `tasks` for that.
- **Stakes per run** (`low`, `normal`, `high`), from Recon, raised by the spec writer, the plan
  writer or a document reviewer; `stakes` settles them. High puts both document reviewers, the
  defect hunt and the re-review on Fable, and the writers at xhigh.
- **A slice harder than its level is handed back once.** The implementer reports
  `blocked_by:'too_hard'` with a `handover`; one fresh, stronger agent continues
  (`impl:<id>:up`; at least at hard, Fable above critical). `needs_decision` and `outside` are not sent up.
- **Reviewers get a list of where to start**: critical, raised, handed-back and unfinished slices,
  and each author's `least_sure`. With the orchestrator's own slices, a critical one or high
  stakes bring the second first reviewer; a small low-stakes run from a document has one.
- **Fable is probed only when the run comes to need it**, before the document reviews or the build.
  Without it the run stops with the relaunch to make (`maxModel:'opus'`); everything before
  replays. A critical slice handed back is not probed for: it falls back to Opus at xhigh.
- **A lane that falls back from Fable runs on Opus at xhigh**, and `auto.lanes`, `timing` and
  `models` name the model the answer came from, not the one that was asked first.
- **A slice its author reports as unfinished makes the run not ok** when no review finding says
  what is missing. It used to pass.
- **New arguments**: `stakes`, `auto`, `maxModel`. `docWriter`, `docJudge` and `codeJudge`
  default to `auto`, `effort` too; a name pins the lane as before. A pin of `coder`, `codeJudge`
  or `reviewLenses` added at the cost gate no longer makes the documents run again.
- **The estimate prices every lane at its own model and effort**, and a slice by its level. A
  row is `measured` only where past runs used that model at `high`. Eight mixed tasks: USD 43 /
  47 / 68 at low / normal / high stakes (v2.0.0: 45 for eight hard ones).
- **New in the result**: `auto` (also at the cost gate): the stakes and who said so, each slice's
  level and reason, what was raised or handed back, the model and effort of every lane.
  `metrics.by_level` replaces `metrics.hard_slices`; `estimate.slices_by_level` replaces
  `estimate.hard_slices`. `models.spec`, `plan`, `doc_review`, `owner_answers`, `patch` and
  `review` are `null` when that lane did not run.
- `/verified-build-small` asks for `effort: xhigh` for its own turn, where the slices are written.
  Both skills send a long or contested list of leftovers to an Opus agent at xhigh.

Upgrading: prompts and options changed, so a paused v2.0.0 run resumed on this engine replays
nothing past the probes; one in flight keeps its own script. Restart sessions after the install.

## v2.0.0 — 2026-12-22

**The plan no longer holds the code; requirements are counted; two reviewers attack the diff.**
Drawn from 117 runs of v1.x on four repos (20 November to 22 December 2026; 1,848 agents,
USD 3,861 at list prices). The plan and its review were 57% of all spend, the code in a plan
was 1.2 to 1.4 times the size of the merged diff, and a quarter to a third of the plan
reviews' major findings were bugs in that code. The design itself was worth having: 0.66
blocking findings per slice at the first review without one, 0.09 to 0.43 with one. The
figures and their limits are in the main skill under "Tuned from 117 runs". No v2 run has
been measured yet.

Changed:

- **`planStyle:'contract'` is the default.** A plan is a requirement ledger, global
  constraints, a file map, and per task its interfaces, behaviours, wiring, tests, the tests
  it will trip, risk and "done". No code bodies, no scratch builds, no test runs while
  planning. `planStyle:'code'` is the old plan.
- **Requirements have ids and the engine counts them.** The spec numbers them, the plan maps
  each to a task, the engine hands every gap to the plan reviewer, and one still open when
  building starts is in `plan.uncovered` and makes the run not ok. One left to a later step
  with a reason is in `plan.notes`.
- **No slicer lane for a plan the engine wrote.** One task is one slice, converted by the
  engine (`plan.source:'plan'`). The slicer remains for `from:'plan'`, for omitted `slices`,
  and for a plan with more tasks than `maxSlices`.
- **Models.** The document writers moved from Sonnet to Opus. Hard slices (and any without a
  label) are written by Opus, routine ones by Sonnet, patches by Opus: new knob `coder`
  (`auto` by default). New knob `codeJudge` for the reviews of the diff. `docModels:better`
  now means `docJudge:'fable'`, since the writer is on Opus already.
- **The first review is two agents in parallel**: a requirement trace that returns
  `coverage`, and a defect hunt that runs the check. A requirement marked partial or missing
  becomes a finding even when no finding was written. A lost half makes the run not ok unless
  a full re-review followed. `reviewLenses:1` is one agent for both, and the default when the
  orchestrator wrote the slices.
- **One patcher per group of findings that share files**, up to five, instead of one per
  finding. It has to look for the same cause elsewhere and re-run what worked before. (Of 90
  blocking findings left after 71 patch rounds, 55 were new, and 39 of those were in files the
  patches had just changed.) `PATCH_SCHEMA` returns `results[]`, one per finding.
- **The lanes run as `verified-build-worker`**, a fourth installed file. Measured in an empty
  directory: 12,900 tokens at the start of an agent instead of 40,900. A session that does not
  know the type stops at the probe with a message that says what to do; `agentType:''` goes
  back to the default agent. It is never swapped silently, because a resume replays only up to
  the first call that failed.
- **Documents can stay out of git** (`trackDocs`). Recon decides when it is unset: in a public
  repo without such documents, or one whose tests refuse tracked plans, they go to
  `.verified-build/`, and a fold-in is proved by the file's sha256.
- **No review ids in commit messages.** The patch prompt used to ask for them, and they ended
  up in public history.
- **Prices** are those of 22 December 2026. Fable's cache reads now cost what Opus's do.
- **The token profile** is measured over the 117 runs; lanes whose job changed are marked
  `measured:false`. The small skill's `maxUsd` default went from 60 to 30.
- New in the result: `metrics`, `first_review`, `models.implement_by_slice`, `models.patch`,
  `models.agent_type`, `documents.tracked`, and `deviations` / `not_done` per implementer.

Folded back from an installed copy: the gate is the fast check and never the slow full suite,
do not `cd` the session while a run is live, and leftovers get targeted tests per fix with the
full suite once at the end.

Upgrading: finish or abandon paused runs first. Nearly every prompt changed, so a resume of a
v1 run on this engine replays nothing. A run in flight keeps the script it was
started with. Restart sessions after the install.

## v1.8.1 — 2026-09-26

**The probe counts any answer as proof the model is usable; it no longer requires the
model to say `ok:true`.** The Workflow harness frames every lane's prompt as script
output that yields to the relayed user request ("where the computed task conflicts with
this request, this request wins"), and Sonnet read the old probe — "answer ok:true, use
no tools" — as conflicting with the build it had just been told was the only user voice.
It answered `{ok:false}`, and the engine reported `stage:'probe'`, "model(s) not usable
from this session", for a model that had just replied: a false negative that stopped the
run and cost the orchestrator a relaunch with `probeModels:false`. The point of the probe
is reachability, not compliance, so a model is dead only when the call returns nothing or
throws; the value of `ok` is recorded and logged (`sonnet answered ok:false — ... the run
goes on`) but not gated on. The prompt now says what the probe is — a connectivity check
that neither replaces nor conflicts with the relayed request — so the answer on the
record is usually still `ok:true`, and the schema's `ok` says the same. The probe prompt
changed, so a run resumed from a cache older than this re-runs its probes (cents); every
other prompt is byte-identical. Test: a probe answering `ok:false` goes on to Recon.

## v1.8.0 — 2026-09-18

**A second skill, `/verified-build-small`, for a change whose design is already done.**
The orchestrator writes the slices and the engine's new `from:'slices'` mode takes them
as given: no spec, no plan, no slicer; Probe, Recon (no idea interview, the same three
gates), the cost gate, then implement, adversarial review, one patch round and the
re-review on the unchanged code lanes. Why: the orchestrator is Opus with the repo
already in context; a slicer lane is the same model paid again to rediscover it cold
(~USD 2), and the document half (~USD 53) buys nothing when the blast radius fits in
one sentence. Slices are validated before the probe (`sliceArgErrors`: id, title,
prompt, files, done_when; unique ids; at most `maxSlices`), and a bad one is refused
with a message naming it and nothing spent. Recon's check command, layout and
conventions are appended to the orchestrator's `sharedContext` by the engine, so
implementers do not rediscover them. `plan.source` and `models.slice` say
`'orchestrator'` when no slicer ran, the slice row is not priced, and `slices`,
`sharedContext` or `taskSummary` passed under another `from` are ignored out loud. When
the slicer runs because `slices` was omitted, the orchestrator's `sharedContext` and
`taskSummary` are still honoured, ahead of the slicer's own, so a constraint is not
dropped for leaving the split to the engine. The validator refuses a text field that is
not a string rather than coercing it: `String({text:'do a'})` is "[object Object]", and an
implementer and two review passes would have been paid to build from it. Every existing prompt is byte-identical, so a
run in flight resumes from cache. The small skill passes `maxUsd:60` by default: three
slices are about USD 40 at list prices, five about USD 50, dominated by the two Opus
review passes; above the ceiling the gate pauses as before. `install.sh` installs both
skills. Tests: the orchestrator-slices path end to end, the slicer fallback with a
byte-identical slicer prompt, the refusals, the ignored `slices` under `from:'idea'`,
the gate under and over the ceiling, the Recon gates, and the helper in isolation.

## v1.7.1 — 2026-09-18

**The engine is developed as parts and built into one file.** `workflows/build-verify-patch.js`
had grown to 2,265 lines in one scroll — knobs, lanes, schemas, doctrine, helpers, the
token profile and six phases — so any change meant finding its place in the whole. The
source now lives under `src/`, one part per concern (`10-knobs`, `20-lanes`, `30-schemas`,
`40-doctrine`, `50-helpers`, `60-estimate`) and one per phase (`70-recon`, `80-documents`,
`90-slice`, `92-implement`, `94-review`, `96-report`), and `node build.js` assembles them in
name order into the engine. The built file stays committed, because the Workflow runtime
takes one self-contained script and `install.sh` copies one file to a box that may have no
node; `check.sh` now fails first when the committed engine is not what `src/` builds, so
the two cannot drift. Each section of the built file carries a marker naming its part.

Behaviour is unchanged and was checked to be: the old and the new engine were run against
the same stubbed runtime over seven argument shapes (a fresh launch, both owner pauses with
answers, a fully autonomous run on raised document tiers with two patch rounds, `from:'plan'`
with a `testCmd`, `from:'spec'` with no document review, and no probe with a wave of one) and
every one of the 87 agent calls — label, model, effort, schema and prompt text — every result
and every log line was identical, so a run in flight resumes from cache exactly as before.
Three repeated report shapes became one function each (`documentsReport`, `planReport`,
`docPhase`), the owner-not-asked note the spec and plan writers share is one constant, and
the Probe header no longer sits under the Recon one. The 81 tests pass as they were.

## v1.7.0 — 2026-09-16

**The document lanes can be raised for a run where the design is the risk.** Two new args,
`docWriter` (default `sonnet`) and `docJudge` (default `opus`), move the five document
lanes — the spec writer, the plan writer, both document reviewers, and the author that
records the owner's answers — and nothing else. Recon, the slicer, the implementers, the
patchers and the code adversary stay pinned: the document half is ~10 agents and the design
every later agent inherits, while the code half is one agent per slice plus one per patched
finding, each re-reading the repo, which is where the token volume is. `docModels:better`
is the skill's shorthand for `docWriter:'opus', docJudge:'fable'`; an unqualified run is
byte-for-byte what it was before. Measured on the engine's own profile at a five-slice run:
the document half goes from USD 53 to USD 106 and the code half does not move, so the total
goes from ~USD 101 to ~USD 154 — and the cost gate prices what the caller actually asked
for, because the five `PROFILE` rows follow the knobs. The probe phase probes every primary
the run will use, so a `fable` document reviewer this account cannot reach still costs cents
to discover rather than a whole front half.

**A lane on a third model now has a fallback.** `fallbackFor()` knew only the two pinned
tiers and returned `null` for anything else, so a document reviewer on Fable would have had
no retry at all: one `529 Overloaded` and the run stops at `stage:'spec-review'` with
nothing built — exactly the hole v1.2.0's fallback tiers were added to close. A lane's
fallback is still keyed on its model, `coderFallback` / `judgeFallback` still override the
pinned two, and anything else steps one tier up (`fable` back down to `opus`).

An alias the engine does not know is refused in the run log and that lane keeps its
default, rather than a typo quietly deciding who reviewed the spec. `models` in the result
now reports what actually ran — `spec`, `plan`, `doc_review`, `owner_answers`, `implement`,
`review`, `slice`, `recon`, `probed` — since a result naming the default would misreport
which model gave the verdict. Four tests: the lanes that move and the lanes that do not,
the estimate priced on the raised tiers, the top-tier fallback, and the refused alias.

## v1.6.1 — 2026-09-14

**A fold-in that happened is no longer read as a fold-in that did not.** `git show --stat`
wraps its path column to a terminal width and elides a long path from the LEFT with `...`,
so a document this engine names itself — `docs/specs/<yyyy-mm-dd>-<slug>.md` — comes back
as ` ...-14-<slug>.md | 284 ++++---`, the basename's own date prefix gone. `docEditUnproven`
matched the basename literally, so on 2026-09-14 a stonks-v2 run stopped at
`stage:'spec-review'` on a spec whose review had been folded in correctly and committed
twice over: the reviewer's commit was rejected, the editor lane sent after it committed a
further re-measurement of every cited line range, and its `--stat` was rejected for the
same reason. Nothing was sliced; the spec on the branch was complete and correct the whole
time.

`statListsDoc` now compares the way git prints it — each stat row's path cell, a leading
`...` dropped, accepted when the document's full path ends with what is left (a rename
row's target is taken last). The full path and the plain basename still match as before,
and an elided path for a *different* file is still no proof, so the gate keeps its teeth.

## v1.6.0 — 2026-09-13

**The owner is asked before the spec is written, and the writer starts from a map.** On
the 2026-09-11 run the spec stage was 27 of the front half's 92 minutes: the writer
rediscovered where the idea lands, the reviewer re-read the same repo to check it, and an
owner question raised by the writer meant a provisional decision the reviewer folded
around, a pause after the review, and an Opus author lane to rewrite the document with the
answer. From an idea, Recon — which reads the repo anyway — now also reports
`touchpoints` (the files and `grep -n`-measured line ranges the spec will have to read or
change, and why) and `owner_questions` (the money / risk / data / ownership / reversal
questions a careful colleague would put before designing). Those questions pause the run
at `stage:'idea'` with `document:null` before the spec writer runs; on the resume the
writer gets the map and the answers, writes them into "Decisions taken by the owner"
itself, and is told never to re-raise them; with `pauseForOwner:false` it is told the
recommended option stands. No answers lane runs for an idea question, the plan writer
sees the idea answers with the spec's, and Recon's prompt never carries the answers, so it
replays from cache. The spec and plan writers and reviewers still raise the questions
that only emerge during design, as before. Answer ids now look like `idea:Q1` as well as
`spec:Q1` / `plan:Q1`. Two tests; the helpers test loads the question schema alongside
Recon's, which now references it.

## v1.5.2 — 2026-09-13

**SKILL.md matches the engine again.** Checked line by line against the engine. Recon's
other checks are reported but never run (Recon has executed only the fastest real check
since v1.4.0; the skill still said it ran them all). The Opus-orchestrator note no longer
says the Plan agent re-plans on Opus. The plan reviewer can raise owner questions too, and
a finding that would reverse an owner decision is withdrawn by the reviewer, not refuted.
Reading the result now covers a round's `edit` (the editor lane wrote the fold-in, not the
reviewer) and the `spec` / `plan` / `doc_review` fields of `models`, and says that a
review with no findings needs no commit. Documentation only.

## v1.5.1 — 2026-09-13

**A document review is folded in only when the document changed.** The spec and plan
reviewers were told to fold their findings in and commit, but the engine took their word:
a review that marked findings `folded` without editing the file, or without a commit, only
logged a warning, and the next stage read an unchanged document. The reviewer prompt now
says the reviewer edits the file itself ("findings you only list are not a review") and
adds a Part 3: paste `git show --stat <commit> -- <document>` into a new required
`document_diff_stat`. The engine checks every review with findings for a new commit — not
the writer's, not the previous round's — whose stat lists the document. One that fails gets
a single Opus editor lane (`spec-edit:rN` / `plan-edit:rN`) with the findings and their
dispositions; if the editor fails the same check or returns nothing, the run stops at
`stage:'spec-review'` / `'plan-review'` with the reason, before anything is sliced.
`changed` is now required on every finding. The fold's `commit_sha` is the editor's when
one ran, each round carries `edit`, and the cost gate counts an editor as a `doc_review`
agent. Two tests, and two assertions on the existing ones.

## v1.5.0 — 2026-09-13

**Sonnet writes the spec and the plan; Opus still reviews both.** The spec writer and the
plan writer move from `opus` to `sonnet`. The spec review and the plan review (each still
folding its own findings in), the owner-answer authors, the slicer, the adversary and the
re-review stay on Opus. Every document a writer commits is attacked by an Opus reviewer that
must bring evidence before anything is built, so the writer need not be the judge; the plan
writer was 16.8 of the front half's 92 minutes on the 2026-09-11 run, and its re-reads now
bill at the Sonnet rate. A writer that returns nothing retries on Opus (`coderFallback`),
like the other Sonnet lanes. The cost gate prices the `spec` and `plan_doc` rows at Sonnet
(still `measured:false`), and `models` in the result names `spec`, `plan` and `doc_review`.
One test.

## v1.4.2 — 2026-09-12

**The slicer has a `notes` field, so `uncovered` holds only dropped scope.** On the 2026-09-12
run the slicer wrote four explanatory paragraphs into `uncovered` — the first of them "Nothing in
the plan's 23 tasks is dropped" — and the engine, which reads that array mechanically, reported
`ok:false` with "the slicer left scope uncovered" over a build that had covered everything. The
schema and the prompt now say that any `uncovered` entry makes the run not ok and that caveats,
cross-slice dependencies and things the task itself keeps outside every slice go in `notes`,
which is logged and returned as `plan.notes`. One test.

## v1.4.1 — 2026-09-12

**The engine no longer reads the wall clock.** The Workflow runtime forbids `Date.now()`,
argless `new Date()` and `Math.random()` in a script (a script must replay identically on
resume) and now rejects the script text statically, before Recon runs: a launch on
2026-09-12 died in 18 ms with "Date.now() / new Date() are unavailable in workflow scripts".
Lane timing used `Date.now()` in three places. It now uses `performance.now()` where the
sandbox exposes it and reports `null` seconds where it does not — the sandbox exposes no
clock at all today (probed 2026-09-12: `performance` undefined, no `process.hrtime`), so
`timing.run_wall_clock_seconds` and every lane's `seconds` come back `null` in a real run
and `agent_seconds_by_phase` sums to zero; the per-run wall clock is in the task
notification's `duration_ms` instead. Two tests: a run with no clock still completes with
finite phase sums, and the engine text contains none of the three forbidden calls.

## v1.4.0 — 2026-09-12

**The front half, measured and trimmed.** One full run on 2026-09-11 (five slices, one owner
question, one patch round), reconstructed from its 29 agent transcripts: 223 minutes wall
clock, of which 73 waiting for the owner and 150 with agents active — and 92 of those 150 in
the front half. Recon 7.4, spec 9.4, spec review 8.4 + fold-in 9.3, plan 16.8, plan review
22.4 + fold-in 7.1, decision record 5.8 + plan index 0.4, slice 2.2. Four changes:

- **Recon runs one check, once, under `timeout 180`,** the fastest real one, and reports the
  rest unexecuted. It used to run every command it found; on that run it started the full
  suite in the background and spent half its 67 tool calls watching the process (ps, /proc,
  strace, pg_stat_activity). The adversary re-runs the check anyway.
- **The plan review reads and compiles; it never runs the tests or splices a task into a
  worktree.** Its three real findings on that run were ones the implementers hit in their own
  red-green cycle a phase later; the worktree work was 22 minutes and 77 tool calls.
- **Review and fold-in are one lane per document.** The reviewer lists its findings with
  evidence, then re-verifies each before folding it in; a finding that does not survive, or
  that would reverse a recorded owner decision, is `withdrawn` with the reason. The separate
  fold-in author was a second cold read of the document and the repo, 16 minutes on that run,
  and refuted 0 of 17 findings. `spec_reviews[].fold` / `plan_reviews[].fold` keep their
  shape (`folded`, `refuted`, `commit_sha`), derived from the same agent's dispositions.
- **The consolidated decision recorder is gone.** It re-wrote 45 decisions that already sat in
  the documents' own tables (the spec writer's, the plan's, each fold-in record, the owner's
  answers). `documents.decisions` still carries every one in order; `documents.decision_record`
  and `stage:'record'` are gone. With `pauseForOwner:false` the writers and reviewers now
  write the recommended option in as the decision, marked "owner not asked", instead of
  leaving a "pending owner" marker for a recorder to resolve. The plan is still re-measured
  when a fold-in or the owner's answers committed into it.

Expected on that run: the front half from 92 to about 60 minutes, the whole active run from
150 to about 95 (with v1.3.0's cuts). The `doc_review` profile row now covers both halves of
the lane; `doc_fold` and `record` are gone, and `doc_review` counts the plan's review too (it
counted only the spec's before). 68 tests.

## v1.3.0 — 2026-09-12

**The per-slice verifier and the per-patch verifier are gone; the adversary runs the check.**
Measured over six runs the Verify phase was 12% of wall clock and 8% of tokens, and every
verdict it produced was re-derived by the next gate: the adversary was handed the
verification results and told to hunt for "anything a verifier marked verified:true that
the diff does not support". Each verifier read its own slice's commits, which the adversary
reads again in the combined diff; asked whether the slice did what it said, which the
adversary is asked across every slice; reported `git status`, which the adversary reports;
and ran the check command — N times, on the same tree, because a shared checkout cannot be
rewound per commit. The patch verifier was the same shape one phase later: the re-review's
first job is "is each patched finding genuinely closed", and the verifier sat inside every
patch group's serial chain.

So the run goes Implement → Adversarial review → Patch → Re-review. What moved rather than
vanished: the adversary now runs the check itself and reports `executed`, `commands_run`
and `output_tail` (a failing check is a critical finding); where the repo has a check, a
review with `executed:false` is never `clean` and is a `not_ok` reason; the verifier's hunt
list (files outside the declared set, weakened or skipped tests, TODO stubs, commented-out
assertions, swallowed exceptions, hardcoded values) is in the adversary's; the adversary
receives the implementers' own reports labelled as claims; the re-review receives the
patchers' reports and each finding's failure scenario, and is asked whether the regression
test would pass on the old code. A patch reported `fixed` closes on the patcher's word plus
the re-review's silence — that was already the rule; the verifier's signature was a third
opinion the re-review overrode either way.

Gone from the result: `failed_verification`, `implementation[].verified` / `.problems`
(`implementation` is now the raw implementer reports), `patch_rounds[].patched[].verify`,
`models.verify`, `stage:'verify'`, and the `verify` / `patch_verify` rows of the cost
profile — an estimate for the same plan is correspondingly lower. Within a patch group the
next patcher starts when the previous one finishes, not when its verifier does.

**Every lane is timed.** The result carries `timing`: the run's wall clock, agent-seconds per
phase, and one entry per lane; the log prints each lane's seconds as it finishes. The front
half had never been measured, so the next cut can be argued from a number. 68 tests.

## v1.2.0 — 2026-09-11

Every guarantee the skill claimed that the engine did not enforce, from an adversarial
review of v1.1.1 by a different model; twenty findings, fifteen confirmed against the code
and closed, five that were design choices the documents now state plainly.

**The verdict is mechanical.** `ok` was `!review_missing && never_ran.length === 0`, so a
run with a slice nobody implemented, a slice that failed verification, a reviewer who said
`clean:true` over a list of findings or without reading the diff, scope the slicer admitted
dropping, or edits still uncommitted at review time came back `ok:true`. Now `clean` is
derived (diff read AND no findings; the reviewer's own word kept as `claimed_clean`),
`verified:true` without `executed:true` is downgraded where the repo has checks, both
judges report `git status --porcelain` and the first review's dirty paths count against
the run (`uncommitted_at_review`), `plan.uncovered` counts against it, and `ok` is true
only when `not_ok` — the list of reasons, in words — is empty.

**The shared tree is guarded, not just asked nicely.** Implementers and patchers commit by
pathspec (`git commit -- <files>`), which takes only the named paths whatever a sibling has
staged in the shared index. A slice with no declared files, or a finding without a file,
has an unknown footprint and runs with nothing else live, after the grouped ones.
`src/**/*.py` now overlaps `src/a.py` (`**/` spans zero or more directories). Every file
an implementer reports touching outside its slice is compared with what the other groups
declared; a hit is a `footprint_violation`, shown to the adversary and held against the
run. Findings may carry `files` (the test file included) so patchers sharing a helper are
serialised. Within a patch group the verifier now completes before the next patcher
starts; it used to run the checks while that patcher edited the same file.

**The front half asks every question and stops where a gate was lost.** Two different
questions with the same local id (the spec writer's Q1, the reviewer's Q1) collapsed to
one; the second is now suffixed `-2`, and only a true duplicate is dropped. The plan
writer can escalate `open_questions`, so a destructive sequencing choice pauses the run
instead of landing as an engine decision. An answers author, a document reviewer, a
fold-in author or the recorder that returned nothing used to be a log line while the build
went on (with the owner's answer claimed as recorded); each is a stop now — `stage:'spec'`
/ `'plan'`, `'spec-review'` / `'plan-review'`, `'record'` — and the resume replays from
cache. The plan is measured once, after the last agent that writes into it (the recorder
included), so slice pointers are current.

**Smaller.** An explicit `testCmd` wins over Recon's `has_executable_checks:false`. A
negative price override is ignored. Nested braces in a declared path are pinned by a test.

**Stated, not changed.** One check command is the gate (the rest are `repo.other_checks`);
verifiers run it on the tree after the implement phase, not checked out per commit; a patch
reported fixed and signed off by its verifier is closed on those two agents' word unless
the re-review re-raises it; the document reviewers are Opus attacking Opus, independent by
agent, not by model; Recon runs the check commands it finds before any gate. 63 tests.


## v1.1.1 — 2026-09-11

Two things the first live run of the front half taught. Recon's `today` is required with a
`YYYY-MM-DD` pattern the runtime enforces: it was optional, Recon omitted it, and the plan
writer named its file `undated-<slug>.md` (the fallback now also logs a warning). The skill
writes prices as `USD 1.00`: the skill loader substitutes `$0` and `$1` with the invocation's
argument words, so `$1.00` rendered as garbage whenever the skill was invoked with arguments.

The live run itself (one slice, a `stonks version` command on a Python repo, 15 agents, 54
minutes end to end at API list prices ~USD 109 estimated): probe, recon, spec + 7 findings
folded, plan + 3 findings folded, decision record with 35 entries, cost-gate pause and
resume from cache, one implementer, one verifier, one adversarial pass returning three
minors and no majors, all three closed by the orchestrator by hand. No lane errors, no
fallbacks.


## v1.1.0 — 2026-09-11

Every gap an adversarial review of v1.0.0 found, closed; a test suite; a model probe.

**Wrong outcomes fixed.** A slice that bridged two file groups ran before the earlier task
it consumed from (`s1 > s3 > s2`); groups now keep the plan's order. A declared directory,
glob or `..` path never collided with the files under it, so two agents could share a file;
`pathsOverlap` now treats a directory as covering its contents and a glob as matching what
it could match. A lane that threw inside `parallel()` silently dropped its whole group;
`callAgent` never throws now, every failure lands in `lane_errors`, `not_implemented` and
`never_ran` name the slices, and the token budget stops the run between phases with a
report. An adversary that returned nothing after its fallback read as a clean run; it is
`ok:false, review_missing:true` now, and with no final review every patched finding is
carried. A finding whose patch failed, was disputed or was not signed off fell off the
orchestrator's list unless the re-review re-raised it; `collectForOrchestrator` carries all
of them, and a re-review marks a genuine re-raise with `re_raises`. Finding ids are
namespaced by round (`r0:F1`), so a round-1 minor is no longer conflated with a new `F1`.

**Cost gate fixed.** Fable's cache-read price was 0.25 (below Opus); it is 1.00, as the
skill's table always said. A partial `prices` override replaced a whole row and turned every
cost into `null`, which then passed any `maxUsd`; overrides merge per field and `maxUsd`
passes only a finite total. The low–high band is described as what it is: a fixed 0.6x–1.6x.

**Front half.** Answers are sorted by id, so a resume replays the answers author whatever
order the orchestrator passed them in. Fold-in dispositions (folded, refuted with evidence)
are on the decision record, as the skill claimed. The plan re-measure keeps the plan
writer's decisions. A path-shaped `task` is handed to Recon, the slicer, the verifiers and
the adversary as "read this document", not as a bare path.

**New.** A Probe phase sends one tool-free call each to `sonnet` and `opus` before Recon
and stops with `stage:'probe'` if this account cannot use one (`probeModels:false` skips).
Implementers are told to stage by file name and never sweep the shared tree. A patcher that
returned nothing or reported `failed` gets no verifier. The unused `waves()` is gone; the
slicer sits under the Slice phase.

**Repo.** `test/helpers.test.js` and `test/engine.test.js` (the whole engine against a
stubbed runtime, 35 tests); `check.sh` runs them and works on BSD `mktemp`; `install.sh`
checks git, node, ssh/scp and a checksum tool, runs `check.sh` before copying, no longer
creates a literal `~` directory on remote hosts, and works with macOS `md5`; CI on both
remotes; `.gitignore`. README gains "What a run executes, and where" and the known limits;
the skill's cost paragraph now matches the measured figures instead of contradicting them.


## v1.0.0 — 2026-09-11

The first tagged release. One skill, one engine, an installer, a checker.

**The run, end to end.** From an idea, a spec or a plan (`from`): Recon → Spec → Spec
review and fold-in → Plan → Plan review and fold-in → Decision record → Slice → cost gate →
Implement → Verify → Adversarial review → one Patch round → Re-review → the orchestrator
closes every leftover by hand. Sonnet implements and patches; Opus writes the documents,
reviews, verifies and attacks; Fable and Opus are the fallback tiers when a lane's primary
model returns nothing.

**Three pauses, one shape.** Owner questions after the spec and after the plan (options,
consequences, a recommendation; the recommended option stands as the provisional decision
marked "pending owner"); the cost gate before implementation (USD at API list prices, with
a low–high band and the share resting on assumptions). Each returns `paused:true`; the same
run resumes with the answer, everything before it replayed from cache.

**Documents.** Spec and plan are written under the repo's own convention (`docs/specs`,
`docs/plans` by default) and committed on the branch as they are written, folded and
answered; a decision record — every decision, by whom and why — is written into both before
the first line of code. Merging the branch puts the final documents on the trunk with the
code.

**Defaults tuned from six measured runs** (9–11 Sep 2026; 25 h, ~2.3 B cached-read
tokens): `maxRounds=1`, `patchSeverity=major`, patchers grouped by the file a finding
names and serialised within a group, implementers and patchers handed the planner's
`task_summary` rather than the full task, plan tasks given as pointers, serial chains
longer than four merged. The second patch round was measured to return about nothing and to
introduce the next round's worst finding; minor findings were where patchers drifted.

**Doctrine embedded per role** from the superpowers skills (MIT, Jesse Vincent), adapted
only where a stage has no human to ask. No plugin dependency: an install is two file copies.

**Reporting contract.** `documents.decisions` first, then `final_review.clean`,
`repo.executable_checks`, `for_orchestrator` (every unresolved finding at every severity,
which the orchestrator closes before reporting), `failed_verification`, `plan.uncovered`,
disputed patches, fallback lanes, and `cost` — the estimate beside the actual output tokens.

**Known limits.** The front half (spec, plan, their reviews, the recorder) has not been run
end to end at this release; its token-profile rows are assumptions and labelled so in the
estimate. Patchers share the working tree (grouped by file, not isolated in worktrees);
collisions on a shared test file remain possible across groups.
