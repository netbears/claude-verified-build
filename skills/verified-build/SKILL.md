---
name: verified-build
description: Run a multi-agent build from an idea, a spec or a plan. From an idea, Opus writes the spec, a second Opus attacks it and folds its findings in, then the same for a plan that is a contract (numbered requirements, interfaces, behaviours, tests; no code); then one fresh agent per task writes the code in parallel, two reviewers attack the combined diff at once (one traces every requirement to code and a test, one hunts defects and re-runs the repo's check), and one patch round closes the critical and major findings (the rest come back to you). The run chooses its own models and effort: its agents rate how hard each task is and what a mistake would cost, and the engine picks Sonnet, Opus or Fable and the effort for every lane from that; any of it can be pinned, and docModels:better puts both document reviewers on Fable whatever the rating. Several runs can work side by side, each in its own git worktree. Works on any git repo in any language or ecosystem — application code, Terraform/OpenTofu, Helm, shell, SQL. Use when the user asks to build, refactor, migrate or fix something non-trivial with verification — "build X with the workflow", "/verified-build", "run the verified build", "implement this and have it reviewed properly", "turn this idea into a spec, a plan and a build", "run these builds in parallel". Not for one-line fixes.
---

# /verified-build — agree what must be true, build it, then attack it

Opus writes the spec; another Opus attacks it. Opus writes the plan as a contract; another
Opus attacks it. One fresh agent per task writes the code. Two reviewers attack the whole
diff at once and one of them re-runs the check. One patch round fixes what matters, and a
last review reads everything again. How strong a model each of them gets, and how hard it
thinks, the run decides itself, task by task.
Nothing is called done because the model that wrote it said so — and what the last pass
leaves standing is yours to close by hand, not a second round's.

## Where a run can start

| `from` | `task` is | the engine does |
|---|---|---|
| `idea` (default) | a paragraph, a prompt, a failing test, a one-line idea | recon maps where it lands and asks the owner's questions first → spec → spec review (folds in) → plan → plan review (folds in) → build |
| `spec` | a finished spec: its path, or its text | plan → plan review (folds in) → build |
| `plan` | a finished, already-reviewed plan: its path, or its text | slicer → build |

If you can already name the files and the end state of one to six changes, use
`/verified-build-small`: it is the same engine without the documents, at under half of the cost.

## The documents

**The plan is a contract, not a program.** It holds a numbered requirement ledger, the
global constraints, a file map, and per task: what it delivers, the interfaces it consumes
and produces, every behaviour as a testable line, how it is wired in, which tests exist and
which will trip, and what "done" is. It holds no code. The implementers write the code once,
against the real tree, and run it. (`planStyle:'code'` brings back the plan with complete
code; "Tuned from 117 runs" says what that cost.)

**Every requirement is counted by the engine, not by a model.** The spec numbers what the
build must deliver (R1, R2, …), the plan's ledger gives each one a task, and the engine
compares the two. A requirement with no task is handed to the plan reviewer as a finding;
one still without a task when building starts is in `plan.uncovered` and the run cannot be
`ok`. One the plan leaves to a later step with a reason (a deploy, an owner action) is in
`plan.notes`. The first review then traces every row to code, a caller and a test.

**Each document gets one adversarial round** (`docRounds`) by a reviewer that must bring
evidence, folds in what survives its own check, and withdraws the rest with the evidence.
Folding in means editing the file: the engine checks each review with findings for a new
commit that lists the document (or a new sha256, for a document outside git). One that fails
the check gets one editor lane (`spec-edit:rN` / `plan-edit:rN`); if that fails too, the run
stops at `stage:'spec-review'` / `'plan-review'` before anything is built. So does a
reviewer that returns nothing, and an author who could not record the owner's answers.

**Where they live.** Normally committed on the branch in the repo's own naming
(`docs/specs/YYYY-MM-DD-<slug>.md`, `docs/plans/…`, or `specDir` / `plansDir`), so they
merge with the code. When Recon finds that committing them would do harm — the repo is
public and holds no such documents, its instructions keep them elsewhere, or a test refuses
tracked plans — they go to `.verified-build/`, a folder git ignores, and
`documents.tracked` is `false`. **Then copy them somewhere durable before you remove the
worktree or the clone**: nothing else holds them. `trackDocs` decides it for Recon.

**The owner is asked the questions that are theirs, and nothing else.** A writer decides the
small things the way a careful colleague would and records each in a "Decisions taken without
the owner" table. A choice that affects money, risk, data or ownership, reverses something
that exists, or is one careful colleagues would make differently becomes an owner question
with two to four options, the consequence of each and a recommendation; the recommended
option goes into the document as the provisional decision, marked "pending owner". Recon asks
the first ones before any spec exists (`stage:'idea'`); the writers and reviewers may add the
ones that only emerge during design. If any is unanswered when its stage ends, **the run
pauses** — see "When the run pauses with questions". `pauseForOwner:false` lets the
recommended options stand instead. Neither the plan nor a review may silently reverse a
recorded owner decision. Every decision, taken or answered, comes back as
`documents.decisions` and is the **first thing you report**.

The stages carry doctrine copied into the engine so it needs no plugin: the superpowers
skills (MIT, Jesse Vincent) and, for the contract plan, get-shit-done (MIT, Lex
Christopherson). Only the interactive parts were adapted: there is no approval gate and
nobody to ask.

This skill is the entry point; the engine it drives is the saved workflow
`build-verify-patch` (`$CLAUDE_CONFIG_DIR/workflows/build-verify-patch.js`). Deliberately
different names — an identically-named workflow shadows the skill in the registry and
the pre-flight below gets skipped.

**Invoking this skill is the explicit opt-in that permits the Workflow tool.**
You may call `Workflow` for this task without asking again. You may not call it
for anything else in the session on the strength of this skill.

## How the code gets built

**One agent per task, always.** A plan the engine wrote is cut into slices by the engine
itself, one per task. (A plan you bring goes through a slicer agent.) Slices that declare a
common file run one after another, each in its own fresh agent: overlap costs wall-clock and
nothing else. A slice that declares **no** files has an unknown footprint, so it runs after
the others with nothing else live; so does a finding without a file in a patch round.

**The level decides who writes it.** The plan rates each task `routine`, `standard`, `hard` or
`critical`, the plan reviewer checks the rating, and what that review found in a task raises
it: see "It chooses its own models and effort". Anything unrated counts as hard.

**A slice that turns out harder than its level goes up once.** Its agent commits only what is
right, reports `blocked_by: 'too_hard'` with what it learned, and one fresh, stronger agent
(at least at `hard`; Fable above `critical`) takes it from there (`impl:<id>:up`). A slice that waits for a decision or for something
outside it is not sent up: a stronger model would only guess better.

**Implementers get a pointer, not the plan**: their task section, the global constraints and
the spec sections their requirements name, plus the writer's brief (`task_summary`). They
report `deviations` (where the tree forced something else) and `not_done`. The reviewers
get the full `task`; it remains the bar. They also get a list of where to look first: the
critical slices, the ones handed back or unfinished, and the place each author said it was
least sure of.

**The first review is two agents at once**, because "is everything that was asked for
there?" and "what breaks?" pull one agent apart. `requirements:r0` traces every requirement
to code, a caller and a test; `adversary:r0` hunts defects and is the only lane that runs
the check. If one of them is lost, the run is not `ok` unless a full re-review followed.

**Patches are grouped by file**: one Opus agent takes up to five findings that share files,
looks for the same cause elsewhere, and re-runs the inputs that worked before. Then one
reviewer reads the whole diff again and runs the check. There is no per-slice and no
per-patch verifier: they repeated what the next gate does.

**The tree is shared.** Every agent works in this session's checkout, or in `workdir`. Implementers and
patchers commit **by pathspec** and never sweep, so a sibling's staged file never rides into
their commit. A file an implementer touched outside its slice that another slice had declared
comes back in `footprint_violations` and counts against the run. A check command that two
agents run at once must tolerate that: a suite that writes to one dev database or one fixed
temp path may fail spuriously, so pass a `testCmd` that does not. A declared directory or
glob collides with every path under it.

## It is repo-agnostic — do not hand-tune it per repo

Nothing about the engine is specific to one project, one language or one test
framework. A **Recon** agent runs first and establishes, from the repo itself: the
git state, what the repo actually is, and the exact command that proves it still
works — a test suite where there is one, otherwise `validate` / `lint` / `build`.
Everything downstream is handed that one answer.

So do not pre-translate the pattern for a new repo, and do not skip the workflow
because a repo "isn't the kind with tests". Terraform/OpenTofu modules, Helm charts,
shell and SQL all verify fine; `tofu validate` and `tflint` are that repo's tests.
Recon discovering the command once is also what stops fifteen agents each guessing a
different one and disagreeing about what "passing" means.

## Do not reach for this when

- The change is one file and obvious. A run of a dozen agents or more to fix a typo is
  waste, and saying so is the right answer.
- You can already name the files and the end state: `/verified-build-small`.
- The user wants to watch and steer each step. This runs headless in the background.

**A repo with nothing executable is a degraded run, not a blocked one.** If Recon
finds no runnable check at all, the workflow still runs and says so — every lane
falls back to reading the diff and `repo.executable_checks` comes back `false`. Report that
caveat with the result: a clean verdict from reading alone is real evidence, but weaker than
one from something that executed. Only decline outright if the change is trivial.

## Pre-flight

The workflow's agents all share **this session's working directory** and commit into
whatever branch is checked out here, unless `workdir` names another checkout.

**Recon enforces these for you** and aborts before spending anything on
implementation, returning `ok:false` with a `stage:'recon'` explanation:

- not a git repo, or a repo with no commits yet → stop
- dirty working tree → stop (override: `allowDirty:true`)
- checked out on the repo's shared trunk → stop (override: `allowTrunk:true`)
- `workdir` given, and Recon does not find itself at the root of that checkout → stop

It works the trunk out from the repo — `origin/HEAD`, the default branch, CI rules —
rather than assuming the name is `main`. When it stops, fix the cause and relaunch; do not
reach for the override just to get moving. They are free to check yourself first
(`git status --porcelain`, `git branch --show-current`).

**The engine also checks, for cents, that what it needs is usable from this session**: one
trivial call per model it is sure to use (`sonnet`, `opus`, and what `docWriter` or `docJudge`
name). A result with `ok:false, stage:'probe'` names the model and says where to look; report
that and stop. Any answer counts, `ok:false` included: the model answered.

`fable` is probed later, and only when the stakes turn out high or a pin puts it on the code.
When that probe fails, the run also returns `stage:'probe'`, but do not stop there: relaunch
the way `error` says (same script, `resumeFromRunId`, plus `maxModel:'opus'`). Everything so far
replays, and Opus does those lanes at xhigh. Tell the user in one line. `probeModels:false`
skips every probe.

**The lanes run as the agent type `verified-build-worker`**, which `install.sh` puts in the
profile's `agents/` folder. It has only the tools the lanes use, so each agent starts with
about half of the default agent's context (a third where the repo has no instructions of its own). Look for it in the agent types this session
lists. If it is not there (a session started before the install, or an install of an older
version), restart the session, or pass `agentType:''` to use the default agent; without
either, the run stops at the probe.

**Two things it cannot do for you:**

1. **Worktrees.** Read the repo's `CLAUDE.md` / `AGENTS.md` and check for
   `.claude/hooks/`. If it mandates a worktree for the paths being touched, or installs
   a hook that DENIES writes outside one, create the worktree first (`EnterWorktree`, or
   `git worktree add ../<repo>-<slug> -b <branch>`) and launch from inside it. Agents
   inherit the guard; a workflow launched from the wrong directory fails fifteen agents
   deep, not at the start.
2. **The thinking at this level is yours**: writing `task`, reading the result honestly,
   closing what is left. The engine sets the model and the effort of every lane itself, so
   neither this session's model nor its effort reaches them. Run this session on Opus. Raise
   it to `/effort xhigh` when you are working the design out with the user before the launch;
   to launch a run and report on it, it need not be. If the session is on Fable, say plainly
   that the lanes do not run on it.

**The gate is the repo's fast check, never its slow full one.** Every implementer and patcher
runs `testCmd` before it reports, and two reviews run it once each, so a 30-minute suite
passed as `testCmd` costs hours (one build issued about 90 full-check commands across two
runs). Pass the mid-size gate the repo's `CLAUDE.md` names, and let the lanes run targeted
tests while they work. The full check runs **once per feature, by you, after the last hand
fix and before the merge**, never inside a lane. If the repo's `CLAUDE.md` says otherwise, it
wins. Without `testCmd` Recon finds the command; an explicit one always wins, also over
Recon's verdict that nothing is executable.

**On the box:** `git`, and whatever the check command needs. `node` is needed only by this
pair's own `check.sh`, never by a run.

## The call

```
Workflow({
  name: 'build-verify-patch',
  args: {
    task:    '<the full task, in as much detail as you would give a good contractor>',
    stakes:  '<optional; low, normal or high, when the user or this conversation settles it>',
    testCmd: '<optional; the exact fast check, e.g. .venv/bin/python -m unittest discover -s tests>',
  },
})
```

`task` is the only required arg. From an idea, write it the way you would brief a
good colleague: what it is for, what must not change, what "done" looks like, and any
decision you have already made — a decision you state is one the spec writer will not
have to take for you. The writers and every reviewer read it, and the code reviewers treat
it as **the bar the work must clear**.

| arg | default | meaning |
|---|---|---|
| `task` | — | required; the idea, the spec or the plan — text or a path, see `from` |
| `from` | `idea` | `idea` \| `spec` \| `plan`: where the run starts (`slices` is `/verified-build-small`) |
| `spec` / `plan` | — | the path of an existing document when `from` is `spec` or `plan` and `task` is not itself that path |
| `testCmd` | discovered by Recon | exact command every lane runs; overrides discovery |
| `workdir` | the session's folder | absolute path of the checkout this run works in, as `git rev-parse --show-toplevel` prints it there. Needed when several runs are live at once |
| `planStyle` | `contract` | `contract` = no code in the plan; `code` = complete code in every task, as before v2.0.0 |
| `docRounds` | `1` | adversarial review-and-fold-in rounds per document the engine writes (0 = write, no review; max 2) |
| `trackDocs` | Recon decides | `true` = commit the documents; `false` = keep them in `.verified-build/`, outside git |
| `specDir` / `plansDir` | repo convention, else `docs/specs` / `docs/plans` | where the engine writes its documents |
| `stakes` | rated by the agents | what a mistake that ships would cost: `low` \| `normal` \| `high`. Given, it is final; otherwise Recon rates it and a later agent can only raise it |
| `auto` | `true` | `false` = no ratings: Sonnet for routine slices, Opus for all else, everything at `high`, as in v2.0.0 |
| `maxModel` | `fable` | the strongest model the run may pick by itself; `opus` = never Fable unless a pin names it (a lane lost to an outage can still fall back to it) |
| `coder` | `auto` | who writes the code: `auto` = by each slice's level; `sonnet` \| `opus` \| `fable` = that model for every slice and patch, the effort still by level |
| `docWriter` | `auto` | model for the spec and plan writers |
| `docJudge` | `auto` | model for the spec and plan reviewers and the author that records the owner's answers; `docModels:better` is `'fable'` |
| `codeJudge` | `auto` | model for every review of the diff |
| `reviewLenses` | `2`, or `1` for a small low-stakes run | agents in the first review: `2` = requirement trace and defect hunt in parallel; `1` = one agent does both |
| `pauseForOwner` | `true` | pause and return the owner questions a lane escalated; `false` = the recommended option stands, no pause |
| `answers` | — | `[{id, answer}]` for the questions a paused run returned (ids look like `idea:Q1`, `spec:Q1`, `plan:Q1`); pass on the resume, keeping earlier answers; order does not matter |
| `approveEstimate` | `false` | pass `true` on the resume after the cost gate to start implementing |
| `maxUsd` | — | a ceiling in USD at API list prices; the cost gate passes without pausing when the expected total is within it |
| `prices` | list prices read 2026-12-22 | override `{sonnet, opus, fable}` × `{in, out, cache_read, cache_write}` USD per million tokens; merged per field, so `{sonnet:{in:3}}` changes one number |
| `maxRounds` | `1` | max review→patch→re-review rounds (capped at 4; `0` = review only, no patching) |
| `patchSeverity` | `major` | only findings at or above this severity are auto-patched (`critical` \| `major` \| `minor`); the rest are handed back |
| `maxSlices` | `15` | max tasks a plan may have, and slices the slicer may cut (capped at 20) |
| `wave` | `15` | max agents live at once while implementing and patching (capped at 16, and by the runtime's own `min(16, cpus-2)`) |
| `effort` | `auto` | `low` \| `medium` \| `high` \| `xhigh` \| `max` = that effort for every agent; `auto` = each lane's own |
| `agentType` | `verified-build-worker` | the agent type of every lane; `''` = the default workflow agent |
| `probeModels` | `true` | one trivial call per model before Recon; `false` skips it |
| `allowDirty` | `false` | run despite a dirty tree — only when those changes are genuinely part of the task |
| `allowTrunk` | `false` | run on the shared trunk. Almost always the wrong answer; branch instead |
| `fallback` | `true` | retry a lane once on another tier when its model returns nothing (terminal API error such as `529 Overloaded`). `false` disables |
| `judgeFallback` | `fable` | model the Opus lanes retry on |
| `coderFallback` | `opus` | model the Sonnet lanes retry on |

Pass a plain string instead of an object and it is taken as `task`. Do not change a model,
`stakes`, `auto`, `maxModel`, `effort`, `planStyle` or `agentType` on a `resumeFromRunId`: they are
part of what the cache replays on, so the lanes run again instead of replaying free. Two exceptions:
at the cost gate `coder`, `codeJudge` and `reviewLenses` are safe, because they only touch what has
not run yet; and after a failed Fable probe `maxModel:'opus'` is, because no Fable lane has run.

## It chooses its own models and effort

Nobody has to pick models before a run. The agents that know the work **rate** it; a fixed
table in the engine turns each rating into a model and an effort. An agent never names a
model, so the same ratings always give the same run, and a resume replays.

**Each task has a level**: how likely is a capable engineer to get it wrong at the first try,
even with care?

| level | the task is | written by |
|---|---|---|
| `routine` | mechanical: the text says exactly what to type | Sonnet, medium |
| `standard` | ordinary feature work with a clear description | Opus, medium |
| `hard` | interacting rules, states or orderings, hidden edge cases, behaviour that must not change | Opus, high |
| `critical` | adversarial or unbounded input, concurrency, a security boundary, data that cannot be repaired | Opus, xhigh |
| handed back above `critical` | | Fable, high |

The plan writer rates. Two things can raise that: the plan reviewer, by saying so, and what the
review found (one or two serious findings in a task, one level; three or more, two). The higher of
the two counts, not their sum. A critical finding, or one in critical code, also gets its patcher at xhigh.

**Each run has stakes**: what would a mistake cost if it shipped? Recon rates them, and the
spec writer, the plan writer and both document reviewers can raise them.

| stakes | when | spec and plan writers | their reviewers | defect hunt and re-review |
|---|---|---|---|---|
| `low` | nobody outside the team would notice | Opus, medium | Opus, high | Opus, high; xhigh when a slice is critical |
| `normal` | everything else | Opus, high | Opus, high | Opus, high; xhigh when a slice is critical |
| `high` | stored data, money or access could be lost, or an interface outsiders use broken, or it cannot be undone | Opus, xhigh | **Fable, high** | **Fable, high** |

The requirement trace stays on Opus at high. No check is ever skipped to save, and no reviewer
runs below `high`. Ratings only go up after the first one.

**What you do.** Pass `stakes` when the conversation has settled it: the user said this touches
billing, or that it is a throwaway. Leave it out otherwise. When the invocation carries
`docModels:better` (`/verified-build docModels:better <the idea>`), or the user asks in words
for stronger models on the spec and the plan, pass `docJudge:'fable'` and treat the rest as the
`task`; no token, or `docModels:default`, leaves it to the run. When the user wants to keep
Fable out of it, pass `maxModel:'opus'`. Name a model or an effort yourself only when the user
did. Because high stakes cost more before the cost gate asks, say in the launch message what a
run costs at normal and at high stakes.

What the engine's own estimate says at list prices, for eight tasks (one routine, two standard,
three hard, two critical unless the row says otherwise):

| | documents | code | total |
|---|---|---|---|
| stakes low | USD 17 | USD 26 | USD 43 |
| stakes normal | 21 | 26 | 47 |
| stakes high | 40 | 28 | 68 |
| stakes high, `maxModel:'opus'` | 26 | 26 | 52 |
| every task standard, stakes normal | 21 | 17 | 38 |
| every task critical, stakes normal | 21 | 40 | 60 |
| `coder:'sonnet'`, stakes normal | 21 | 18 | 39 |
| `auto:false`, every task hard | 21 | 24 | 45 |

## When the run pauses with questions

A result with `paused:true` is not a finished run and not a failure. It carries
`stage` (`idea`, `spec` or `plan`), `document` (the file, complete with the
recommended options as provisional decisions; `null` at the `idea` stage, where Recon
asked before any document was written), and `questions`, each with `question`,
`options[].label` / `consequence`, `recommended` and `why`.

Do this, in order, without editing the document yourself:

1. **Ask the user every question in one `AskUserQuestion` call** (up to four per
   call; more questions, more calls). One question per entry, the options as given, the
   recommended one **first** with "(Recommended)" appended to its label, each option's
   `consequence` as its description, and `why` in the question text. The user can pick
   "Other" and type; pass that text as the answer verbatim.
2. **Relaunch the same run**: `Workflow({ scriptPath: <the script file the launch
   result named>, resumeFromRunId: <its run id>, args: { …the original args, answers:
   [ …answers_so_far, {id, answer} for every question ] } })`. Same script, same task,
   same knobs — only `answers` differs. Every agent before the pause replays from cache
   at no cost; an author then records the owner's decisions in the document and the run
   continues. A run can pause three times for questions (before the spec,
   after the spec, after the plan); keep every earlier answer in the list on each resume.
3. If the user cannot answer now, stop there and say so: the document is written, with
   the recommended options marked pending, and the run resumes later
   from the same run id in this session. Do not pass `pauseForOwner:false` to get past
   a pause the user has not answered.

Never answer an owner question yourself. The pause exists because the writer judged
this decision to be the owner's; a decision you take there is exactly the silent
decision the pause was built to prevent.

## The cost gate

Before the first implementer the engine returns early with `paused:true, stage:'estimate'`
and an `estimate`, unless `approveEstimate:true` (or a covering `maxUsd`) was passed. The
estimate is arithmetic: a per-agent token profile measured over 117 runs, priced at
Anthropic's first-party API list prices, that is, what a **non-subscription licence** would
be billed. It carries `spent_so_far_usd` (the documents, already written), `ahead_usd` with
a low–high band of 0.6x–1.6x (the middle 80% of measured planned runs lay between 0.63x and
1.45x), `total_expected_usd`, `of_which_from_unmeasured_assumptions_usd` (lanes on a
model or at an effort no past run used, or whose job changed in v2.0.0), the price table, and a `breakdown` that
names the model and effort of every row. It does not count what the smaller worker agent saves, so
expect it to be high.

Do this:

1. Show the user the figure as a short table: spent so far, ahead (low–high), total,
   and the share resting on assumptions; say in one line that it is API list pricing and
   that a subscription is not billed per token but the size of the run is the same. Under it,
   what the run decided, from `auto`: the stakes and why, and the levels of the slices
   (`auto.slices`), naming the critical ones and any the review raised. The user can still pin
   `coder`, `codeJudge` or `reviewLenses` here without paying for the documents again.
2. Ask with one `AskUserQuestion`: proceed, or stop. Never approve on the user's
   behalf, and never pass `approveEstimate:true` or `maxUsd` on the first launch to skip
   the gate unless the user has said so for that run.
3. On proceed, relaunch with the same script, `resumeFromRunId`, and the original args
   plus `approveEstimate:true`. Everything before the gate replays from cache. On stop,
   report where the documents are and that nothing was implemented.

At the end, `cost.estimate` and `cost.output_tokens_actually_spent_this_turn` come back
together; report both so the profile can be corrected when it is off.

## While it runs

It is a background run: you get a task id immediately and a notification when it
finishes. **Do not poll it, do not re-invoke it, and never write the result
yourself** — `/workflows` is where the user watches live progress. If they ask
before the notification lands, say it is still running.

**Do not move this session into another directory while a run without `workdir` is live.** An agent
starts in the folder the session is in at that moment, so a `cd` or an `EnterWorktree` takes the
agents that start later along: a patch has landed on the wrong branch that way,
and a reviewer has checked the wrong tree. Work elsewhere with absolute paths or a
subshell (`(cd other && ...)`, `git -C other ...`).

**A second run beside this one** is fine when it has a worktree of its own: see the next section.

## Several runs at once

Independent builds can run side by side from one session, each in its own git worktree, with
`workdir` naming it. **Read `parallel-runs.md` in this skill's folder before you start the second
one**: a run knows nothing of the others, so the separate databases and ports, the version and
migration numbers, the merge order and the review of the two together are yours. In short:

- One worktree and branch per run, made with `git worktree add`, never two runs in one checkout.
  `workdir` on each of them, and the session parked in a folder that is none of them.
- Each `task` says what the other run builds and which files are not its own.
- They merge one at a time, with the full check after each, because every review saw one build only.

One feature is still one run: it already builds up to fifteen slices at a time.

## Reading the result

First check `paused` — a paused run is handled by "When the run pauses with questions"
or "The cost gate" above (`stage` says which), not reported as a result. Then check `ok`
and `stage`.

**`ok` is mechanical.** It is `true` only when the run completed and every gate passed:
every slice implemented, the final review read the diff, ran the check and found nothing,
both halves of the first review done, no requirement left uncovered, no undeclared file
touched inside another slice's footprint, nothing uncommitted at review time. Anything else
is `ok:false` with **`not_ok`**, a list of the reasons in plain words — read it out. A
reviewer's `clean:true` over a non-empty findings list, without `diff_reviewed`, or — where
the repo has checks — without `executed:true` is treated as not clean (the reviewer's own
word is kept as `claimed_clean`).

- `stage:'probe'` — a model, or the worker agent type, is not usable from this session.
  `error` says which and what to do. Usually nothing ran; when it was Fable, probed late, the
  documents may be written, and the relaunch in `error` replays them.
- `stage:'recon'` — the run never started: report the reason (dirty tree, trunk, not a
  repo, git missing, not where `workdir` says) and what to do about it, rather than describing it as a failed build.
- `stage:'spec'` / `'plan'` — a document writer returned nothing after its fallback, or
  the author recording the owner's answers did (the document still says "pending owner").
- `stage:'spec-review'` / `'plan-review'` — a document reviewer returned nothing, or its
  findings never reached the file, even after the editor lane; `error` says which. Relaunch.
- `stage:'implement'` / `'review'` with an `error` naming the token budget —
  the turn's "+Nk" ceiling was nearly spent and the engine stopped between phases with a
  partial report; `lane_errors` and whatever ran are in it.
- `stage:'review'` with `review_missing:true` — the work was implemented but **the last
  review returned nothing after its fallback, so it is unreviewed**. `for_orchestrator`
  then carries every finding of the last round because nothing confirmed any of them
  closed. Say "unreviewed" in the headline; a run like this is never clean.
- `stage:'implement'` with `never_ran` non-empty — the runtime dropped those slices before
  an implementer ran; they have no commits.

Otherwise report these, in this order:

0. **`documents.decisions`** — every decision behind the build, whoever took it: the
   writers', each review's fold-ins and withdrawals, and the owner's answers, in order.
   Then `documents.spec_path` / `documents.plan_path` (and, when `documents.tracked` is
   `false`, where you copied them), plus each document's review (`spec_reviews`,
   `plan_reviews`: `fold.folded`, `fold.refuted` with the evidence, `fold.commit_sha`;
   where a round's `edit` is set, the reviewer never wrote its findings into the file and
   the editor lane did, so say so). Report the decisions **before** anything about the code:
   a build on a decision the owner would have made differently is a wrong build, however
   clean. Where `from` was `plan` this block is empty.
1. **`final_review.clean`** — the headline. `true` means the last adversarial pass
   found nothing meeting its bar. **Anything else means the work is not clean**, and
   you must say so plainly rather than leading with what got fixed.
2. **`repo.executable_checks`** — if `false`, nothing was ever executed in this run
   and every verdict rests on reading the diff. State that in the same breath as the
   headline, not as a footnote.
3. **`first_review.coverage`** — one row per requirement: `met`, `partial`, `missing` or
   `outside`, with the evidence. Every `partial` and `missing` one also became a finding
   (`Q-…` ids come from the trace). Say how many of how many were met at the first review,
   and which are still open.
4. **`for_orchestrator`** — the complete list of what is still unresolved, at **every**
   severity: the last review's `open_findings`; everything any round handed off (below
   `patchSeverity`, `patch_rounds[].handed_off`) or deferred (past the 15-per-round cap,
   `patch_rounds[].deferred`); and every finding a patcher returned nothing for, reported
   `failed`, or disputed. Each carries its `source`; a dispute's source quotes the
   patcher's evidence, and you judge it: do not quietly treat it as fixed or as broken.
   Finding ids are namespaced by the review that raised them (`r0:F1` from the first
   pass, `r1:F1` from the re-review), and a re-review finding whose `re_raises` names an
   earlier id has replaced it. `for_orchestrator_by_severity` gives the counts. This list
   is not the user's to-do, it is yours; see "Close the leftovers yourself". If
   `stopped_at_round_cap` is true the review-left findings were never patched at all.
5. **`implementation`** — every implementer's own report, unjudged: read `deviations` and
   `not_done`. **`not_implemented`** — slices whose implementer (and its fallback) returned
   nothing; **`lane_errors`** — every lane that returned nothing or threw, with the reason;
   **`footprint_violations`** — two agents may have been in that file at once, so read those
   files yourself; **`uncommitted_at_review`** — work outside the reviewed diff. A run with
   lane errors and a clean verdict is one where something was judged by fewer eyes than
   designed; say which.
6. **`plan.uncovered`** — requirements nobody built; it makes the run `ok:false`.
   **`plan.notes`** is informational: what the plan leaves to a later step, and why. Pass
   that on, because somebody still has to do it. `plan.source` says who cut the slices
   (`plan`, `slicer`). A `plan.largest_group` equal to the slice count means the slices all
   shared files and the run was fully sequential: slow, not broken.
7. **`metrics`** — blocking findings at the first review, per slice, and what the patch
   round left behind. Report it in one line against the baselines in "Tuned from 117 runs";
   it is the evidence for the next change to this skill.
8. **`auto`** — what the run decided and why: `stakes` (level, who said so, what would be
   lost, who raised it), and per slice its level, the reason, the model and effort,
   `raised_because`, and `handed_back` where the first agent gave it up. Say the stakes and
   any raised or handed-back slice in a line or two. `metrics.by_level` has slices, blocking
   findings and hand-backs per level: when a level's figure is far from its baseline in
   "Tuned from 117 runs", say so, because that is what the table gets corrected from.
   **`models`** — what actually ran: `implement_by_slice`, `patch`, `review`, `spec`,
   `plan`, `doc_review`. **`models.fallbacks.used`** lists lanes whose model returned
   nothing and were re-run once on another tier. Say which verdicts came from a fallback:
   "reviewed by Fable because Opus was overloaded" is a different sentence from "reviewed by
   Opus".
9. **`timing`** — expect `null` figures: the sandbox exposes no clock. The run's wall
   clock is the task notification's `duration_ms`.

`workdir` says which checkout all this is in, in the pauses too: with several runs live, name it.

Then give the user the diff command from `diff_command` so they can read the whole
thing themselves — after you have closed the leftovers, so the diff they read is the
finished one. `repo.check_command` is what was actually run, and `repo.other_checks` lists
checks Recon found but did not run.

**Never report a clean run when `clean` is not `true`.** The entire point of paying
for an adversary is that its verdict survives contact with the summary.

## Close the leftovers yourself — all of them, minors included

The engine stops after one patch round and auto-patches only critical and major
findings on purpose: a second round and the minor patches were measured to cost more
than they returned. That bargain only holds if you close the rest. So, before you write the
report, work through **every** entry in `for_orchestrator`, critical first, minors included:

1. Read the finding's `failure_scenario` and the code it names. Decide honestly
   whether it is real. A finding you refute needs the same concrete evidence a
   patcher's dispute would — a command you ran, a line you read — written into the
   report; "seems fine" is not a refutation.
2. Fix each real one the way the finding's `fix_hint` suggests unless you have a
   better reason, with a regression test where the repo can run one. Look for the same
   cause elsewhere, and re-run an input that worked before. Do not widen scope.
3. Run each fix's targeted tests and commit, one concern per commit, in the repo's
   convention, with no finding ids in the message. Then run the full suite once, after the
   last fix and before the merge — not just the fast gate the lanes ran, because that set is
   exactly what let the leftovers through — and never once per fix.
4. Report every entry with its outcome: **fixed** (with the commit), **refuted**
   (with the evidence), or **left open** (with why, which should be rare and never
   "it was only minor"). A finding you did not look at is left open, and you say so.

**When the list is long or contested, get help.** With more than five entries, or a disputed or
critical one you cannot settle by reading, and this session below `xhigh`: give those entries to
one `general-purpose` agent with `model:'opus'` and `effort:'xhigh'`, their full text, the diff
command, the spec and plan paths, and rules 1 to 3. Read its diff yourself before you report it.

A list of findings you decided not to touch is not a shipped state; it is homework handed
back to the person who paid for the run to avoid it.

## Tuned from 117 runs (v2.0.0, 2026-12-22)

One person's 117 runs on four repos, 20 November to 22 December 2026: 1,848 agents, 254
agent-hours, USD 3,861 at list prices, read back from every agent's transcript. All of them
ran v1.x, nearly all on the 5.5 models.

| lane | share of spend |
|---|---|
| plan writer | **33%** |
| plan review | **24%** |
| reviews of the diff | 12% |
| spec review | 11% |
| implement | 10% |
| spec writer | 4% |
| slicer, patch, probe, recon | 7% together |

Blocking (critical or major) findings per slice at the first review of the diff, which is
the best measure of quality the runs carry:

| the run started from | document models (writer / reviewer) | runs | per slice |
|---|---|---|---|
| idea | opus / fable | 26 | 0.09 |
| idea | sonnet / opus | 7 | 0.15 |
| spec | opus / fable | 20 | 0.14 |
| spec | sonnet / opus | 16 | 0.43 |
| a finished plan | — | 10 | 0.30 |
| slices written by the orchestrator | — | 28 | 0.66 |

What that says, and what changed because of it:

1. **The plan was the cost, and most of the plan was code.** The code in a plan was 1.2 to
   1.4 times the size of the diff that was merged, written serially by one agent in a median
   50 minutes, then reviewed, then written again by the implementers. A quarter to a third of
   the plan reviews' major findings were bugs in the plan's own code. So the plan keeps its
   requirements, interfaces and behaviours and loses the code.
2. **The plan and its review stay.** Slices built without a design had 0.66 blocking findings
   each, against 0.09 to 0.43 with one, and most of what plan reviews caught was missing
   scope, wrong behaviour and wrong facts about the repo, which no later lane is cheaper at.
3. **Opus writes the documents**: runs with an Opus writer had fewer blocking findings. That
   comparison also changed the reviewer, so it is a reason, not a proof.
4. **Thinking moved to the implementers**, so hard slices moved to Opus.
5. **Requirements are counted.** "Something the spec asked for that no slice built" kept
   coming back at the first review, so the ledger, the engine's own check and the second
   first-review lane exist.
6. **Patches caused the next finding.** 173 blocking findings went into 71 patch rounds; 90
   came out, 55 of them new, and 39 of those 55 were in files the patches had just changed.
   So one stronger patcher takes the findings that share a file and must check the siblings
   and the inputs that worked.
7. **Every agent started with about 47,000 tokens** of tool, skill and connector listings and
   instructions, which came to 18% of all spend. The worker agent starts with about half of
   that in a real repo, a third in an empty directory.
8. **Documents and review ids leaked into public repos**, hence `trackDocs` and the rule
   against ids in commit messages.

What it does not say: nothing here was a controlled comparison, the runs were not equally
hard, and a blocking finding is what a reviewer found, not what was there. v2.0.0 has no runs
behind it yet: the contract plan, Opus as an implementer and the two-lens review are
inferences from the numbers above. The second lens also looks for more, so a higher count at
the first review is not by itself worse; what the re-review still finds
(`metrics.after_patch_blocking`; 90 over 71 patched runs, so 1.3 each) is the fairer test. If
v2 runs do worse on it, `auto:false`, `planStyle:'code'`, `docWriter:'sonnet'`, `coder:'sonnet'`,
`reviewLenses:1` and `agentType:''` together are close to v1.8.1.

**The ratings (v2.1.0).** The levels and stakes were tried on the same runs before they were
built in. A model rated all 681 slices from their text alone, without knowing how they ended:

| level | slices | blocking findings per slice | cost against the average slice |
|---|---|---|---|
| routine | 57 | 0.02 | 0.6x |
| standard | 225 | 0.12 | 0.8x |
| hard | 293 | 0.20 | 1.0x |
| critical | 106 | 0.61 | 1.8x |

Number of files, directories and topic words said next to nothing. A plan review's findings add
to the rating: 0.10 per slice where it had none in the task, 0.24 for one or two, 0.95 for three or
more. With both, the critical level held 29% of the slices and 60% of the blocking findings.
Sonnet rated the stakes of 107 runs the same way: 7 low, 63 normal, 37 high, with 1.0, 1.1 and
2.05 blocking findings per run. At the same level, slices whose documents Opus wrote and Fable
reviewed had 0.10 blocking findings and those by Sonnet and Opus 0.29.

The last column is by the rating from the text. With the review's raises on top a critical slice
cost 1.4x, because the level then holds more slices. The estimate prices a run at the raised
levels and takes 0.6, 0.75, 0.95 and 1.5.

What that does not say: it shows **where** builds go wrong, not that a stronger setting there
puts it right. Every past implementer was a Sonnet at `high`; Opus as an implementer, and any
effort but `high`, are taken from Anthropic's published results, not from these runs. The figures
per level are the baseline to hold `metrics.by_level` against.

## Why these models, and what it costs

The models are **chosen in the workflow, not inherited from your session**. At list prices,
USD per million tokens:

| | input | output | cache read | cache write |
|---|---|---|---|---|
| Fable 5.2 | 8 | 40 | 0.20 | 10 |
| Opus 5.6 | 4 | 20 | 0.20 | 5 |
| Sonnet 5.6 | 2 | 10 | 0.10 | 2.50 |

(Written without a dollar sign on purpose: the skill loader substitutes a dollar sign
followed by a digit with the invocation's argument words.)

A lane re-reads its context on every call, so most of its tokens are cache reads, and Fable
and Opus now pay the same for those. What a stronger model costs is its output and its first
read. Sonnet is half of Opus on every meter: worth taking for mechanical work, and too small
a difference to save on a hard slice whose bug costs a patch and a re-review.

**Effort** is how thorough an agent is; the model is how capable it is. Work that goes wrong
because something was skipped (an edge case, a caller, a second run) wants more effort; work
that was clearly tried and is still wrong wants a stronger model. That is why the levels climb
in effort first and only the last step changes to Fable. At `medium` an agent uses roughly 0.7
of the tokens it uses at `high`, at `xhigh` roughly 1.25 of them (Anthropic's published runs of
the 5.x models; not measured here). `max` is never chosen by the run.

**Fallback tiers.** `agent()` returns nothing when a subagent dies on a terminal API error
after the runtime's own retries, and a review that returned nothing is a diff nobody
reviewed. So every lane retries **once** on another tier: Opus lanes on Fable, Sonnet lanes
on Opus, Fable lanes on Opus. The retry has a `:fb-<model>` label and is recorded in
`models.fallbacks.used`. It exists because on 2026-09-03 Opus was overloaded for about
ninety minutes, every judge lane returned nothing, and the run reported `ok:true` with no
verification. An agent the user skips mid-run also returns nothing and gets the same retry.

A run from an idea is about 15 to 35 agents. Right for a multi-file feature; badly wrong for
a small fix. If the user seems not to have priced it in, say the number before you launch —
once, then do as they ask.
