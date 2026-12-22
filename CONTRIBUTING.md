# Contributing

The set is small on purpose: two skill files (`verified-build`, `verified-build-small`), the
guide both use when several runs are live (`skills/verified-build/parallel-runs.md`), the
one engine both drive, and the agent type its lanes run as
(`agents/verified-build-worker.md`). Most changes are a prompt edit, a knob, or a row in the
token profile. This is how to make one without breaking the copies that run it.

The engine file is **built**. Its source is the parts under `src/`, one per concern —
`05-auto.js` (the tables that turn a rating into a model and an effort, and the rules for
raising one), `10-knobs.js` (args → constants), `15-decide.js` (what this run decided), `20-lanes.js` (`callAgent`, fallbacks, waves),
`30-schemas.js`, `40-doctrine.js`, `50-helpers.js` (the pure functions the helper tests
pull out), `60-estimate.js` (the token profile and prices), then one part per phase
(`70-recon.js`, `80-documents.js`, `90-slice.js`, `92-implement.js`, `94-review.js`,
`96-report.js`). `node build.js` concatenates them, in name order, into
`workflows/build-verify-patch.js`, which stays committed because the Workflow runtime
takes one self-contained script and `install.sh` copies one file. The parts share one
scope: a `const` is visible to every part after it, a function to every part. Edit a
part, never the built file — `check.sh` fails when the two disagree.

## The shape of a change

1. **Edit in a clone of this repo**, never in a profile's copy. Profiles are installs.
   Edit under `src/` and run `node build.js`; commit the rebuilt engine with the part.
2. **Keep the skills and the engine in step.** A knob that exists in the engine but not in
   a skill's argument table is a knob nobody uses (`test/docs.test.js` fails on one); a result field a skill tells the orchestrator to read must exist
   in the engine's return value. An arg that only one mode reads (`slices`,
   `sharedContext`, `taskSummary` for `from:'slices'`; `docWriter`, `spec`, `pauseForOwner`
   and the rest for the document modes) is documented in the skill that uses it, not
   both. Check both before you commit.
3. **Run `./check.sh`.** It first checks that the committed engine is what `src/`
   builds, then wraps the engine body in a function before `node --check`, because the
   script's top-level `return` is a Workflow-runtime feature that bare `node --check`
   rejects, then runs the tests. Keep `export const meta = {…}` at the
   top level and a pure literal: no variables, calls, spreads or template strings inside it.
   **Write the test first.** `test/helpers.test.js` pulls every pure helper out of the
   engine by name (keep each one a top-level `function name(...) {}`), and
   `test/engine.test.js` runs the whole script against a stubbed runtime with canned
   agent answers keyed by label. A knob, a return field or a failure path that is not
   asserted there is one the next edit can break silently — the ordering bug that put a
   bridging slice ahead of the task it consumed from was a five-line test away.
4. **Commit in the convention the engine asks of its own agents**: a subject that says
   what the thing now does, present tense, no trailing period; the body says why, with
   the measurement when there is one.
5. **Install everywhere** with `./install.sh <every profile> <host>:<dir>` and read the
   checksums it prints. Restart a resident session on a server.
6. **Record it in `CHANGELOG.md`** under the next version, and tag the release.

## Rules the engine relies on

- **No clock, no randomness.** `Date.now()`, `new Date()` and `Math.random()` throw inside
  a Workflow script because they would break resume. Today's date comes from Recon
  (`date -I`); anything random is varied by index.
- **Agents rate, the table picks.** No prompt asks an agent which model or effort to use, and no
  lane names one itself: it calls `settingFor(job, key)`. (Recon and the plan index are the
  exceptions: mechanical, always on Sonnet.) A model in a lane's options that did
  not come from there is one no pin reaches and no estimate prices. A decision may depend on
  the arguments and on what agents returned, on nothing else, or a resume decides differently.
- **Ratings only go up, and checks are never skipped.** Auto changes who does a job and how hard
  they think. A reviewer below `high` fails a test.
- **Cache-safe pauses.** A resume replays every `agent()` call whose prompt and options are
  unchanged. So a prompt that runs *before* a pause must never contain the thing the pause
  collects (an owner's answer, an approval), or the resume re-runs it at full cost. Put
  such inputs only in prompts that run after the pause.
- **One agent per slice.** Never merge slices into one context. Serialise through declared
  file overlap. Patches are the exception: findings that share a file go to one patcher, up
  to `MAX_FINDINGS_PER_PATCHER`, because separate ones kept breaking each other's fixes.
- **What code can check, code checks.** The engine compares the requirement ledger with the
  tasks itself, and a requirement marked missing becomes a finding even when the reviewer
  wrote none. Do not hand such a check back to a model.
- **The worker agent is part of the engine.** A lane that needs a tool must find it in
  `agents/verified-build-worker.md`; a tool added there is paid for by every lane on every
  turn, so add one only when a lane cannot work without it.
- **A lane does not know where it is.** `agent()` takes no folder, and a lane starts wherever the
  session stands at that moment. `callAgent` puts `workdir` in front of every prompt
  (`inWorkdir`), so a prompt says "this checkout" and never a path of its own; a raw `agent()`
  call that uses tools would run in the wrong tree. Paths that come back go through `relativeTo`
  before anything compares them.
- **No lane throws.** `callAgent` turns every failure into `null` plus a `lane_errors`
  entry; every caller handles `null`. A raw `agent()` call belongs only in the probe,
  where a fallback would hide exactly what is being checked.
- **Finding ids are namespaced by round** (`r0:F1`). Anything that compares findings
  across rounds compares those ids, and a re-review's `re_raises` points at one.
- **Findings need evidence.** Every reviewer schema requires a concrete failure scenario or
  a command-and-output; keep it that way. A finding without evidence is noise the patch
  round pays for.
- **The doctrine blocks are quotations.** They come from the superpowers skills and, for
  `DOCTRINE_CONTRACT`, from get-shit-done, both MIT. Adapt them only where a stage has no
  human to ask or a measurement says otherwise, and keep the attribution in `LICENSE.md`.
- **2-space indent** in the engine. Imports from other machines have arrived re-indented;
  fix that before merging, never copy over.
- **Prompts are cache keys.** A resume replays an `agent()` call only while its prompt and
  options are byte-identical, so a refactor that must not disturb in-flight runs keeps every
  prompt string exactly as it was (v1.7.1 was checked that way: same calls, results and logs
  from the old and the new engine under a stubbed runtime).

## Changing the numbers

- **Defaults** (models, `planStyle`, `reviewLenses`, `maxRounds`, `patchSeverity`, `wave`,
  `maxSlices`) were set from measured runs. Change them with a measurement, and write the
  measurement into the main `SKILL.md`'s "Tuned from 117 runs" section so the next person
  knows why. The `metrics` block of every result is made for that comparison.
- **The auto-decide tables** (`src/05-auto.js`). The words of `LEVEL_RULE` and `STAKES_ITEM` are
  what the ratings were measured with: change them and the figures beside them stop holding. To
  move a row, collect `metrics.by_level` over enough runs to see it (the hard level gives about
  one finding in five slices) and compare like with like: same level, both settings.
- **The token profile** (`PROFILE` in the engine) feeds the cost gate. A line is
  `measured` when its row's `on` lists the model and the effort is `high`; the rest are
  assumptions, `EFFORT_TOKENS` included. Replace them with figures reconstructed from real
  transcripts (`agent-*.jsonl` under the workflow's transcript directory carry per-turn
  `usage`; one API response can span several lines, so count each message id once) and
  add the model to `on`.
- **Prices** (`DEFAULT_PRICES`) are Anthropic first-party list prices with a cache date in the
  comment. Update the date when you update the numbers.

## What not to do

- Do not add a plugin, package or network dependency. An install is five file copies.
- Do not make the engine repo-specific. Recon exists so that nothing else has to know what
  the repo is.
- Do not answer an owner question or approve a cost gate inside the engine or the skill's
  instructions. Those pauses exist precisely so a person decides.
