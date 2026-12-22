# verified-build

Two Claude Code skills and the saved Workflow they drive: from an idea, a spec or a plan to
adversarially reviewed code, with the owner asked only the questions that are theirs
and told the cost before a line of code is written.

**One agent writes the spec; another attacks it and mends what held. The same for a plan that
says what must be true and leaves the code out. One fresh agent per task writes the code. Two
reviewers attack the whole diff at once, one per requirement and one for defects, and re-run
the repo's check. One patch round fixes what matters, and a last review reads it all again.**
Nothing is called done because
the model that wrote it said so, and what the last pass leaves standing is closed by hand, at
every severity, before the result is reported.

**Nobody picks models or effort.** The agents that know the work rate it: how hard each task is,
and what a mistake would cost. The engine turns the ratings into Sonnet, Opus or Fable at the
effort that fits, for every stage and every task, and shows what it decided at the cost gate.

Works on any git repo in any language: the first agent discovers from the repo itself what
"the checks pass" means, so the engine is never hand-tuned per project.

Two skills drive it, one section each below. `/verified-build` starts from an idea, a
spec or a plan and designs before it builds. `/verified-build-small` starts from slices
you have already written and runs only the code half: implement, review, patch,
re-review. Both share the engine, the layout, the install and the measurements that
shaped the defaults.

## /verified-build: from an idea to reviewed code

### How a run looks

```mermaid
flowchart TD
    I([idea · spec · plan]) --> PB[Probe<br/>one trivial call per model: usable from this account, worker agent installed?]
    PB --> R[Recon<br/><i>sonnet</i>: git state, ecosystem, the one check command — run once, time-capped — today's date, may documents be committed here; from an idea, where it lands and what the owner must decide first]
    R --> Q0{owner<br/>questions?}
    Q0 -- yes --> P0[[pause · ask the owner · resume with answers]]
    Q0 -- no --> S
    P0 --> S[Spec<br/><i>by stakes</i>: from recon's map and the owner's answers, every requirement numbered]
    S --> SR[Spec review<br/><i>by stakes</i>: attacks with evidence, then edits the spec with what survives re-verification]
    SR --> Q1{owner<br/>questions?}
    Q1 -- yes --> P1[[pause · ask the owner · resume with answers]]
    Q1 -- no --> P
    P1 --> P[Plan<br/><i>by stakes</i>: a contract — requirement ledger, interfaces, behaviours, wiring, tests, a level per task; no code]
    P --> G[[engine: does every requirement have a task?]]
    G --> PR[Plan review<br/><i>by stakes</i>: checks the ledger against the spec and the plan against the tree, then edits the plan; what it finds raises a task's level]
    PR --> Q2{owner<br/>questions?}
    Q2 -- yes --> P2[[pause · ask · resume]]
    Q2 -- no --> SL
    P2 --> SL[Slice<br/>the engine: one task = one slice; an agent only for a plan it did not write]
    SL --> C{cost gate<br/>USD at API list prices}
    C -- approve --> IM[Implement<br/>one fresh agent per slice, TDD, <i>by level</i>; too hard after all → one stronger agent; chains serialised, groups in parallel]
    C -- stop --> X([documents written, no code])
    IM --> A1[Requirement trace<br/><i>opus</i>: each requirement to code, a caller and a test]
    IM --> A2[Defect hunt<br/><i>by stakes</i>: reads the whole diff, re-runs the check, tries what worked before]
    A1 --> F{findings?}
    A2 --> F
    F -- none --> DONE([result])
    F -- critical / major --> PT[Patch<br/><i>opus</i>, one agent per group of findings that share files; same cause elsewhere, nothing that worked broken]
    PT --> A3[Re-review<br/><i>by stakes</i>: reads every patch and the whole diff, re-runs the check]
    A3 --> DONE
    F -- minor --> DONE
    DONE --> O[Orchestrator closes every leftover by hand, then reports:<br/>decisions first, verdict, requirements met, leftovers, cost]
```

| Stage | Model | What it produces | Gate |
|---|---|---|---|
| Probe | Sonnet and Opus; Fable when the run comes to need it | one trivial answer each | a model or the worker agent type is not usable here → stop, for cents |
| Recon | Sonnet | git state, ecosystem, the one check command (the fastest real one, run once under a time cap), today's date, the docs convention and whether documents may be committed; from an idea, the files and line ranges it lands on and the owner's questions; the stakes of the run | not a repo, dirty tree or the trunk → stop; unanswered owner questions → **pause** |
| Spec | Opus¹ | the spec, every requirement numbered, the owner's answers recorded; small decisions recorded, big ones escalated | |
| Spec review | Opus¹ | findings with evidence; the same lane edits in what survives its re-verification and withdraws the rest with evidence | the file did not change, even after one editor lane → stop; unanswered owner questions → **pause** |
| Plan | Opus¹ | the contract: a requirement ledger, and per task its interfaces, behaviours, wiring, tests, level and "done"; no code | |
| Plan review | Opus¹ | the ledger against the spec, the plan against the tree: names, ranges, wiring, the tests it will trip; told by the engine which requirements have no task | as for the spec |
| Slice | — | one task = one slice, made by the engine; an Opus slicer only for a plan it did not write | a requirement still without a task → the run cannot be `ok` |
| Cost gate | — | spent so far, ahead with a low–high band, total, at API list prices | **pause** until approved |
| Implement | by level² | one fresh agent per slice; a commit each; deviations, gaps and the least sure place reported | harder than its level → handed once to a stronger agent |
| First review | Opus, and Opus or Fable³ | one traces every requirement to code, a caller and a test; one hunts defects and re-runs the check | a review that did not run the check is never clean; a lost half counts against the run |
| Patch (1 round) | Opus² | critical and major findings only, one agent per group that shares files | |
| Re-review | Opus or Fable³ | every patch and the whole diff read, the check re-run | |
| Orchestrator | you | closes every leftover at every severity by hand, then reports | |

¹ The writers think harder and the reviewers move to Fable when the stakes are high; `docWriter`
and `docJudge` pin them. ² `coder` pins it. ³ Fable when the stakes are high; `codeJudge` pins it.

Nothing is lost quietly. `ok` is mechanical: true only when every slice was implemented,
the final review read the diff, ran the check and found nothing, no requirement was left uncovered,
no implementer touched a file another slice had declared, and nothing was uncommitted at
review time — otherwise `not_ok` lists the reasons. A lane that returns nothing or throws
— primary and fallback alike — is recorded in `lane_errors`; a slice with no implementer
result is named in `not_implemented`; a document reviewer or answers author that
returns nothing, or a review whose findings never reach the file, stops the run before
any code is built; an adversary
that never returned makes the run `ok:false` with `review_missing:true` rather than
clean; and a finding whose patch failed or was disputed stays on the orchestrator's list,
while one reported fixed is closed only by the re-review's silence after it has read the
patch diff. Every result carries `metrics`: blocking findings per slice at the first review and
what the patch round left behind, so the next tuning argument starts from a number. The turn's token
budget, where one is set, stops the run between phases with a partial report.

Four pauses, all of the same shape: the run returns early with `paused:true`, the
orchestrator asks the user, and the same run resumes with the answer. No prompt before a
pause mentions the answer, so every earlier agent replays from cache.

### Use

```
/verified-build <an idea, a paragraph, a failing test — or the path of a spec or a plan>
```

`from: idea | spec | plan` picks where the run starts; `idea` is the default. Read
`SKILL.md` for the pre-flight, the arguments, the four pauses and how to report a result
honestly: the decisions taken first, then the adversary's verdict, then the leftovers
closed by hand, then the cost. The skill is the opt-in that permits the Workflow tool.

### The default run

```
/verified-build Add a --since flag to the export command: ISO dates only, tested, docs updated.
```

which the orchestrator turns into

```js
Workflow({ name: 'build-verify-patch', args: {
  task: 'Add a --since flag to the export command: ISO dates only, tested, docs updated.',
} })
```

### How it picks models and effort

| a task is | because | written by |
|---|---|---|
| `routine` | the text says exactly what to type | Sonnet, medium |
| `standard` | ordinary feature work with a clear description | Opus, medium |
| `hard` | interacting rules, hidden edge cases, behaviour that must not change | Opus, high |
| `critical` | hostile or unbounded input, concurrency, a security boundary, data that cannot be repaired | Opus, xhigh |
| handed back above `critical` | its first agent could not do it | Fable, high |

| the stakes are | because a mistake would | documents written / reviewed by | defects hunted by |
|---|---|---|---|
| `low` | bother nobody outside the team | Opus medium / Opus high | Opus, high (xhigh with a critical slice) |
| `normal` | be a visible bug | Opus high / Opus high | Opus, high (xhigh with a critical slice) |
| `high` | lose or leak data, money or access, break an interface outsiders use, or not be undone | Opus xhigh / **Fable high** | **Fable, high** |

The plan writer sets the levels, and what the plan review finds in a task raises them. Recon
sets the stakes, and later agents can raise them. Ratings only go up, no check is skipped to save, and
no reviewer runs below `high`. Agents rate; a fixed table picks, so a resumed run picks the same.

The ratings were tested on 681 slices of 107 past runs before they were built in, from the text
alone: 0.02 / 0.12 / 0.20 / 0.61 serious findings per slice for the four levels. File counts and
topics predicted next to nothing. That shows where builds go wrong; that a stronger setting there
puts it right is what the next runs have to show (`metrics.by_level` in every result).

Anything can be pinned:

```
/verified-build docModels:better Add a --since flag to the export command: ISO dates only, tested, docs updated.
```

puts both document reviewers on Fable whatever the stakes (`docJudge:'fable'`). `stakes` settles
what is at stake, `maxModel:'opus'` keeps the run off Fable, `coder`, `docWriter` and `codeJudge`
name a model for their lanes, `effort` sets one for all, and `auto:false` is the fixed routing of
v2.0.0. An alias the engine does not know is refused in the run log.

What the engine estimates for eight tasks (one routine, two standard, three hard, two critical),
at API list prices:

| | documents | code | total |
|---|---|---|---|
| stakes low | USD 17 | USD 26 | USD 43 |
| stakes normal | 21 | 26 | 47 |
| stakes high | 40 | 28 | 68 |
| stakes high, `maxModel:'opus'` | 26 | 26 | 52 |
| `coder:'sonnet'`, stakes normal | 21 | 18 | 39 |
| `auto:false`, every task hard | 21 | 24 | 45 |

Of the 107 past runs, 37 would have been rated high.

The cost gate shows the figure for the run at hand before a line of code is written, and
`estimate.breakdown` names the model and effort of every row; `auto` says what was decided and why.

## /verified-build-small: you write the slices, it builds and attacks them

The second skill, for a change whose design is already done. The orchestrator has
investigated, can name the files and the observable end state, and writes the slices
itself; the same engine takes them as given (`from:'slices'`) and runs only the code
half. **No spec, no plan, no document review, no owner questions, no slicer.** What is
left is the code half: a fresh agent implements each slice, on the model and effort the
level you gave it calls for; one reviewer (two with a critical slice or high stakes) traces what
`task` asks for, attacks the whole diff and re-runs the check; one patch round fixes what
matters, a last review reads it all, and the leftovers are closed by hand. The skill asks for
`xhigh` effort for the turn it runs in, because writing and rating the slices is the design.

### How a small run looks

```mermaid
flowchart TD
    I([task + slices, written by the orchestrator]) --> V[Validate<br/>every slice has a unique id, a title, a prompt, a done-when and a list of files; at most maxSlices — refused before anything is spent]
    V --> PB[Probe<br/>one tool-free call each for sonnet and opus: usable from this account?]
    PB --> R[Recon<br/><i>sonnet</i>: git state, ecosystem, the one check command — run once, time-capped; no idea interview, no owner questions]
    R --> S{slices<br/>given?}
    S -- yes --> N[Shared context<br/>the orchestrator's, with Recon's check command, layout and conventions appended by the engine]
    S -- no --> SL[Slice<br/><i>opus</i> cuts the task, as it would for from:'plan'; the orchestrator's context still goes first]
    N --> C{cost gate<br/>expected total within maxUsd? the skill passes 30}
    SL --> C
    C -- within --> IM[Implement<br/>one fresh agent per slice, TDD, <i>by level</i>; too hard after all → one stronger agent]
    C -- above --> P[[pause · show the figure · resume with approveEstimate]]
    P --> IM
    IM --> A[Adversarial review<br/><i>by stakes</i>: traces what the task asks for, reads the whole diff, re-runs the check]
    A --> F{findings?}
    F -- none --> DONE([result])
    F -- critical / major --> PT[Patch<br/><i>opus</i>, one agent per group of findings that share files]
    PT --> A2[Re-review<br/><i>by stakes</i>: reads every patch and the whole diff, re-runs the check]
    A2 --> DONE
    F -- minor --> DONE
    DONE --> O[Orchestrator closes every leftover by hand, then reports:<br/>the decisions it took writing the slices, verdict, leftovers, cost]
```

| Stage | Model | What it produces | Gate |
|---|---|---|---|
| Validate | — | the orchestrator's slices checked mechanically: unique ids, every text field a non-empty string, `files` a list of paths (empty means an unknown footprint, run alone), at most `maxSlices` | malformed → refused with the slice named, nothing spent |
| Probe | sonnet, opus | one trivial answer per model | a model or the worker agent type is not usable here → stop, for cents |
| Recon | Sonnet | git state, ecosystem, the one check command (the fastest real one, run once under a time cap); no idea interview | not a repo, dirty tree or the trunk → stop |
| Slice | Opus | **only when `slices` is omitted**: the task cut into file-disjoint slices, as for `from:'plan'` | |
| Cost gate | — | the same estimate as the full run, minus the document rows; `plan.source` says who cut the slices | passes without pausing when the total is within `maxUsd` (the skill passes 30); above it, **pause** |
| Implement | by the slice's level | one fresh agent per slice; a commit each; the shared context carries the orchestrator's notes and Recon's | |
| Adversarial review | Opus, or Fable when the stakes are high; a second agent, on Opus, with a critical slice or high stakes | everything `task` asks for traced to code and a test, the whole diff read, the check re-run, the implementers' reports judged as claims; findings with a concrete failure scenario, or `clean:true` | a review that did not run the check is never clean |
| Patch (1 round) | Opus | critical and major findings only, one agent per group that shares files | |
| Re-review | Opus or Fable | every patch and the whole diff read, the check re-run | |
| Orchestrator | you | closes every leftover at every severity by hand, then reports; the decisions behind the build are the ones you took writing the slices, so say them | |

`ok` is the same mechanical verdict as the full run. The result has no documents block
(`documents.from` is `'slices'` and the rest is empty), `plan.source` is
`'orchestrator'` or `'slicer'`, and `plan.uncovered` can only be non-empty when the
slicer ran: scope the orchestrator left out of its own slices is the orchestrator's to
know.

### How to trigger it

```
/verified-build-small <the task, with the files and the end state you already know>
```

The orchestrator then does the work the full run's spec and plan lanes would have done,
in the session: greps the names the task mentions, opens the files, and writes one slice
per file-disjoint piece of work, each with a self-contained prompt and a complete list of
the files it will touch. It states the expected cost in the launch message and turns the
invocation into

```js
Workflow({ name: 'build-verify-patch', args: {
  from: 'slices',
  task: 'Add a --since flag to the export command: ISO dates only, tested, docs updated.',
  slices: [
    { id: 's1', title: 'parse --since', prompt: '…', files: ['src/cli.py', 'tests/test_cli.py'], done_when: '…', risk: 'hard', risk_why: 'time zones, the empty range' },
    { id: 's2', title: 'filter export rows', prompt: '…', files: ['src/export.py', 'tests/test_export.py'], done_when: '…', risk: 'routine' },
  ],
  sharedContext: '<where things live, what not to touch, the naming rule>',
  taskSummary: '<optional, at most ~250 words: the brief implementers get instead of task>',
  maxUsd: 30,
} })
```

`task` is the bar the adversary holds the work to, so every hard constraint goes there.
Implementers see the brief (`taskSummary`, or the full `task` without one), the shared
context and their own slice, nothing else; patchers see the brief only. Slices that
declare a common file run one after another, each in its own fresh agent; a file an
implementer touched outside its slice that another slice had declared is reported and
held against the run. The engine appends Recon's check command, layout notes and
conventions to `sharedContext`, so the orchestrator does not repeat those. Omit
`slices` and the Opus slicer cuts the task instead (one more lane, about USD 1); the
orchestrator's `sharedContext` and `taskSummary` are honoured on that path too, ahead
of the slicer's own. `slices`, `sharedContext` or `taskSummary` passed under another
`from` are ignored, and the run log says so.

**What it costs.** At API list prices from the engine's own profile: probes and Recon about
USD 0.50, an implementer from about USD 0.40 (routine) over 1.80 (hard) to 3.50 (critical), each
review of the diff about USD 2.60 on Opus and 4.20 on Fable (two of them, three with a second
first reviewer), a patched finding about USD 0.90. Three hard slices with one
patch round come to about USD 13, five to about USD 17. The skill passes `maxUsd:30`, so a run
within that proceeds without a round trip and the orchestrator says the figure at launch;
above it, the run pauses at the cost gate exactly as the full one does. Pass the user's own
ceiling as `maxUsd` when they named one.

### Several runs at once

Both skills can run beside another run from the same session, each in its own git worktree:

```js
Workflow({ name: 'build-verify-patch', args: { workdir: '/work/wt/app-export', task: '…' } })
Workflow({ name: 'build-verify-patch', args: { workdir: '/work/wt/app-import', task: '…' } })
```

The Workflow runtime gives an agent no folder of its own: it starts wherever the session stands at that
moment. `workdir` is put in front of every agent's prompt; Recon has to prove it is at the root of
that checkout, or the run stops before anything is designed or built; and the defect hunt looks for commits that
went to another checkout or came from one. It is an instruction with checks around it, not a sandbox.

What no run can see is the orchestrator's: ports and databases, version and migration numbers both
would claim, the merge order, and a review of the two together. `skills/verified-build/parallel-runs.md`
is the list. One feature is still one run, which already builds up to fifteen slices at a time.

### Which one to reach for

| | `/verified-build` | `/verified-build-small` |
|---|---|---|
| you have | an idea, a paragraph, a failing test | the files, the change and the end state, already investigated |
| the risk is in | the design | the code |
| who decides the split | the plan, after a second Opus attacked it | you, in the session; Opus slices only if you decline to |
| owner questions | Recon, the spec writer and the plan writer may pause to ask | none: there is no idea stage to raise them |
| cost gate | always pauses | passes within `maxUsd:30`, pauses above |
| at list prices, five hard slices | about USD 40 (USD 21 documents, USD 19 code) | about USD 17 |
| blocking findings per slice at the first review, before v2.0.0 | 0.09 to 0.43 | 0.66 |

Neither is for a one-line fix, and neither is for a user who wants to steer each step:
both run headless in the background.

## Layout

```
skills/verified-build/SKILL.md     the entry point: pre-flight, the arguments, the pauses, how to read a result
skills/verified-build/parallel-runs.md   several runs at once: when, how to set them up, what they share, how to bring them together
skills/verified-build-small/SKILL.md   the small entry point: you write the slices; no spec, no plan, no slicer
agents/verified-build-worker.md    the agent type every lane runs as: the few tools the lanes use, so each starts small
workflows/build-verify-patch.js    the engine: one deterministic Workflow script, plain JS, no dependencies — BUILT from src/, do not edit
src/NN-<part>.js                   the engine's source, one part per concern (the auto-decide tables, knobs, lanes, schemas, doctrine, helpers, estimate, then a part per phase)
build.js                           assembles src/ into the engine (`node build.js`); `--check` says whether the committed engine is stale
install.sh                         checks the tools, runs check.sh, copies the five files into Claude config dirs (local or user@host:dir)
check.sh                           build check, syntax check of the engine, then the tests
test/helpers.test.js               the pure helpers (path overlap, grouping, prices, the level and stakes tables, the review verdict, the orchestrator's list) in isolation
test/engine.test.js                the whole engine run against a stubbed runtime: every pause, gate and failure path
test/docs.test.js                  the skills against the engine: every argument documented, the worker agent complete
test/load-helpers.js               pulls the pure helpers out of the built engine for the tests
CONTRIBUTING.md                    how to change it without breaking the copies that run it
CHANGELOG.md                       what changed, by version
```

CI runs `./check.sh` on every push (`.gitlab-ci.yml`, and `.github/workflows/check.yml`
on the mirror).

The five installed files travel together. The names differ on purpose: an
identically-named workflow would shadow a skill in the registry and skip its pre-flight.

## Install

```
./install.sh                                   # $CLAUDE_CONFIG_DIR or ~/.claude
./install.sh ~/.claude-work ~/.claude-personal  # several profiles
./install.sh cloud:~/.claude-stonks             # a remote box, via scp
```

`install.sh` copies both skills, the guide for several runs, the engine and the worker agent —
five files, five checksums. Then restart every Claude Code session that will use it, a resident one on a
server included: skills and agent types are read at session start, and a run in a session
that does not know the worker agent stops at the probe (`agentType:''` runs without it).
Every copy should be byte-identical; `install.sh` prints the checksums so you can see it.

**What a box needs.** `git` — every lane of a run commits and diffs. `ssh` and `scp` for a
remote install target. `node` (18 or later) only for `check.sh`, which `install.sh` runs
before copying anything so a broken engine is never installed (`--no-check` skips it on a
box without node). No plugin, no package. On an API-key account, the models the engine
uses — `sonnet` and `opus`, plus `fable` for high stakes, a critical slice handed back, a pin or a fallback (`maxModel:'opus'` avoids the first two) — must be enabled for the organisation; the engine probes what
it is sure to use, for cents, and stops with `stage:'probe'` if a model does not answer.

## What it costs and where the money went

The shape of the run comes from 117 runs of v1.x on four repos (20 November to 22 December
2026), read back from 1,848 agents' transcripts: 254 agent-hours and USD 3,861 at list prices.

| Lane | Share of spend |
|---|---|
| plan writer | 33% |
| plan review | 24% |
| reviews of the diff | 12% |
| spec review | 11% |
| implement | 10% |
| spec writer | 4% |
| slicer, patch, probe, recon | 7% together |

More than half went into a plan that carried the code: 1.2 to 1.4 times the size of the diff
finally merged, written by one agent in a median 50 minutes, reviewed, and then written again.
So the plan became a contract. The design itself earned its keep: slices built without one had
0.66 blocking findings each at the first review, against 0.09 to 0.43 with one. The whole
argument, the numbers behind every default and what they do not prove are in the main skill
under "Tuned from 117 runs"; earlier measurements are in `CHANGELOG.md`.

In dollars v2.0.0 is not the cheapest shape this engine has had. The estimator puts eight hard
tasks at about USD 45, against about USD 34 for v1.8.1's default (Sonnet writing the documents
and all the code) and USD 61 for v1.8.1 with `docModels:better`; the worker agent takes off
roughly a tenth that no estimate counts yet. `coder:'sonnet'` with `docWriter:'sonnet'` is the
cheap end.

## What a run executes, and where

Every agent works in **the session's checkout**, or in the one `workdir` names, on the branch checked out there, with the
tools the session has. Recon finds the repo's check commands — CI config, Makefile,
package scripts — and runs exactly one of them, the fastest real one, once, under a
three-minute cap, before naming it the check every later lane runs; so launching on a
freshly cloned repo runs that repo's own scripts on your machine, as any test runner
would. The repo's `CLAUDE.md`
and `AGENTS.md` are quoted into every prompt as binding conventions. Launch only on repos
whose scripts and instructions you would run by hand.

**Known limits.** The tree is shared: implementers (and patchers) in different groups run
at once in one checkout, up to `wave` of them. Implementers commit by pathspec (`git commit --
<files>`) and never sweep, a slice with no declared files runs with nothing else live, and
a file touched inside another slice's footprint is reported and held against the run — but
a check command that cannot tolerate two concurrent runs (one dev database, one fixed temp
path) can fail spuriously; pass a `testCmd` that can, or expect a re-run. The defect hunt runs
the check on the tree as it stands after the implement phase, not checked out per commit;
there is no per-slice verifier (see the changelog for v1.3.0). The
runtime's worktree isolation is not used because each slice's commits would land on a
different worktree. Recon runs the check command before any gate; launch only on repos
whose scripts you would run by hand. v2.0.0 changed what several lanes do and has no measured
runs yet: those rows of the cost estimate are labelled as assumptions.

## Doctrine

The stages carry the doctrine of the [superpowers](https://github.com/obra/superpowers)
skills by Jesse Vincent (MIT): brainstorming for the spec writer, writing-plans for the
plan writer, the spec and plan reviewer templates, receiving-code-review for the reviewers'
fold-in half, test-driven-development and verification-before-completion for implementers,
systematic-debugging for patchers, and the code-reviewer calibration for every judge. The
contract plan takes its rules (requirement ids that must each have a task, wiring named
explicitly, no code in a plan's actions) from
[get-shit-done](https://github.com/gsd-build/get-shit-done) by Lex Christopherson (MIT). Both
are copied into the engine so an install without the plugin behaves identically. Only the
interactive parts were adapted: there is no approval gate inside a run, and "ask your
partner" became "decide and record, or escalate to the owner".

## Licence

MIT — see `LICENSE.md`. The embedded doctrine keeps its own MIT notices there.
