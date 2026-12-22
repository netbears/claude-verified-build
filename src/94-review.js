// ---------------------------------------------------------------------------
// Phase 3 — Adversarial review. BARRIER: the adversary needs the whole diff. The first
// review is two agents at once (REVIEW_LENSES), because the two questions pull apart:
// "is everything that was asked for there?" is answered from the requirements outwards,
// "what breaks?" from the code outwards, and one agent doing both did the second. Only the
// defect hunt runs the check. After a patch round ONE
// agent re-reads the whole diff and re-runs the check.
// There is no per-slice verifier: every slice's verifier used to run the same check on
// the same tree (a shared checkout cannot be rewound per commit) and hand a verdict to
// the adversary, which was told to re-check it against the diff anyway. Measured over
// six runs the phase was 12% of wall clock and 8% of tokens for verdicts the next gate
// re-derived. The verifier's hunt list and its check run moved into the adversary.
// ---------------------------------------------------------------------------
// The ledger the trace works from: the plan's own when the engine wrote the plan.
const LEDGER = planDoc && Array.isArray(planDoc.requirements) ? planDoc.requirements : []

// lens: 'trace' (requirements) and 'hunt' (defects + the check) are the two halves of the
// first review; 'all' is one agent doing both; 'recheck' is the re-review after patches,
// which hunts over the whole diff but does not trace again what the first trace settled.
function reviewPrompt(lens, roundLabel, extra) {
  const trace = lens === 'trace' || lens === 'all'
  const hunt = lens !== 'trace'
  return [
    'You are the ADVERSARIAL REVIEWER. Your job is to REFUTE the claim that this work is complete and correct.',
    'You are not here to be reassuring, and a clean verdict you cannot defend is worse than a false alarm.',
    (lens === 'trace' ? 'YOUR HALF OF THE REVIEW IS THE REQUIREMENTS: is everything that was asked for really there? A second reviewer is\n' +
      'hunting defects and running the check at this moment; leave both to them, but never keep a defect you saw to yourself.' : ''),
    (lens === 'hunt' ? 'YOUR HALF OF THE REVIEW IS DEFECTS: what breaks, and does the check pass? A second reviewer is tracing every\n' +
      'requirement to code at this moment; leave that to them, but never keep a gap you saw to yourself.' : ''),
    '',
    'OVERALL TASK — this is the bar the work must clear:',
    TASK_TEXT,
    '',
    (PLAN_PATH ? 'THE PLAN DOCUMENT THE WORK MUST MATCH, task by task: ' + PLAN_PATH + (SPEC_PATH ? ' (spec: ' + SPEC_PATH + ')' : '') : ''),
    'THE SLICES THAT WERE EXECUTED:',
    JSON.stringify(plan.slices.map((s) => ({ id: s.id, title: s.title, ...(s.covers && s.covers.length ? { covers: s.covers } : {}), done_when: s.done_when })), null, 2),
    (plan.uncovered && plan.uncovered.length ? '\nThe planner already admitted leaving out: ' + plan.uncovered.join(' | ') : ''),
    (violations.length ? '\nIMPLEMENTERS THAT TOUCHED A FILE ANOTHER SLICE DECLARED (two agents may have edited it at once — read those files with suspicion):\n' +
      violations.map((v) => '  ' + v.slice + ' touched ' + v.file + ', declared by ' + v.collides_with.join(', ')).join('\n') : ''),
    '',
    'WHAT THE IMPLEMENTERS CLAIM — their own reports. Claims, not evidence: checks_passed is self-reported and',
    'nobody has re-run anything since. Read the notes for files touched outside a slice and for anything left undone:',
    JSON.stringify(implReports, null, 2),
    '',
    (extra || ''),
    (startHere.length ? 'START HERE, where past builds and the authors themselves say the trouble is likeliest:\n' + startHere.join('\n') +
      '\nThen read the rest with the same care: 4 in 10 of the blocking defects in past builds were in slices nobody had marked.\n' : ''),
    'READ THE ACTUAL DIFF YOURSELF — do not review the reports:',
    '  ' + DIFF_CMD,
    'Set diff_reviewed:true only if you ran that and read the output.',
    'Then run `git status --porcelain` and report it verbatim in dirty_paths: anything uncommitted is work the',
    'diff does not contain, and a check that passed on it proves nothing about the branch.',
    (!hunt
      ? 'DO NOT RUN THE CHECK COMMAND: the other reviewer does, in this same tree. Run a single test where a requirement turns\n' +
        'on it. Set executed:false; it does not count against you.'
      : HAS_CHECKS
      ? 'RUN THE CHECK YOURSELF, first. ' + TEST_LINE + ' You are the only lane in this run that executes it after the code\n' +
        'was written: paste the real tail into output_tail, the command into commands_run, and set executed:true. A\n' +
        'failing check is a finding (critical) with the output as its failure_scenario. A review that did not run\n' +
        'the check is executed:false and can never be clean. If you could not run it (broken env, missing\n' +
        'credentials), say so plainly and return executed:false.'
      : 'There is nothing executable in this repo. ' + TEST_LINE + ' Set executed:false and checks_available:false.'),
    '',
    'THE REPO YOU ARE REVIEWING: ' + (recon.ecosystem || 'unknown') +
    (HAS_CHECKS ? '. Its check command is: ' + CHECK_CMD : '. It has NO executable checks.'),
    (recon.conventions ? 'Conventions it documents, which a violation of IS a finding:\n' + recon.conventions : ''),
    '',
    (trace ? [
      'TRACE EVERY REQUIREMENT, and return one `coverage` entry for each, none skipped. ' + (LEDGER.length
        ? 'The ledger:\n' + LEDGER.map((r) => '  ' + r.id + ' (' + r.where + '): ' + r.text + (r.not_built_because ? ' [the plan leaves this outside the build: ' + r.not_built_because + ']' : '')).join('\n')
        : 'There is no ledger: first list every behaviour, limit, message, document and constraint the task asks for, numbered R1, R2, …'),
      (LEDGER.length ? 'The ledger is the plan\'s own list and may have holes. Read the ' + (SPEC_PATH ? 'spec' : 'task') + ' from the top as well: something it asks for that the\nledger lacks is a finding.' : null),
      '- Work backwards from what a user, a caller or a job would see. For each requirement find the code that delivers it, the',
      '  place that reaches that code (a route, a registration, a call, a render), and the test that would fail without it.',
      '  Exists but is never reached = missing. Reached but no test would notice it gone = partial.',
      '- Values count: a limit, a message, a default or a unit that differs from the requirement is a finding.',
      '- Documents, changelogs, counts, version numbers and help text that describe what changed: does the code do what they say?',
      '- Every entry in the implementers\' `not_done` and `deviations`: is it a gap in what was asked for?',
      '- Scope the diff adds that nobody asked for.',
      '- A requirement that is partial or missing is also a finding, with its id in `requirement`.',
      '',
    ].filter((l) => l !== null).join('\n') : ''),
    (hunt ? [
      'HUNT SPECIFICALLY FOR:',
      (trace ? null : '- Requirements that no slice implemented, when you happen on one.'),
      '- Integration seams: an assumption slice A relies on that slice B quietly changed.',
      '- What used to work. For each rule, parser, query or branch the diff changes, take the inputs the old code handled and',
      '  try them on the new; where reading does not settle it, run both (a `git worktree` of ' + BASE.slice(0, 12) + ' in a temporary directory).',
      '- Behaviour the diff changes that no test or check covers, and tests that would pass with the change taken out.',
      '- Edge and error paths: empty, null, zero, negative, very large, unicode, concurrent, partial failure, a second run.',
      '- Cost on large or hostile input: a loop inside a loop over the same text, a slice or a search repeated per match, a',
      '  request or a write per row. Time it at two sizes rather than guess.',
      '- Anything an implementer reported done, or a check it reported passed, that the diff does not support.',
      '- Files touched outside a slice\'s declared set; tests or checks weakened, skipped or deleted to make things',
      '  pass; TODO stubs standing in for the work; commented-out assertions; except/catch blocks that swallow the',
      '  error a check was supposed to surface; a value hardcoded where it should be derived.',
      '- Commit messages, comments and documents that carry finding ids, slice numbers, internal paths or names that do not',
      '  belong in this repo: read `git log ' + BASE.slice(0, 12) + '..HEAD`.',
      '- Work that went to another checkout, or came from one. Run `git merge-base --is-ancestor <sha> HEAD` on every commit the',
      '  reports name. One that is not on this branch, and whose change is not in the diff either, is a critical finding: say',
      '  where it is (`git branch -a --contains <sha>`; a sha git does not know is in another repo) and give `git cherry-pick`',
      '  of it here as the fix. A commit in the log above that no report names and that is not one of this run\'s documents',
      '  belongs to somebody else: a finding too, for the orchestrator to settle; no patcher removes it.',
      '- Defects in whatever idiom this repo is written in, not just general-purpose code smells. For infrastructure',
      '  that means things like a resource replaced where it should be updated in place, state or lifecycle rules',
      '  dropped, a hardcoded account/region/environment, a secret committed, a permission widened beyond the task,',
      '  or a change that silently destroys data on apply. Judge the diff on its own terms.',
      '',
    ].filter((l) => l !== null).join('\n') : ''),
    DOCTRINE_REVIEW_CALIBRATION,
    'RULES:',
    '- Under uncertainty, default to raising the finding. A false positive costs one patch; a false negative ships.',
    (HAS_CHECKS
      ? ''
      : '- Nothing here can be executed, so the diff is the only evidence. Weigh it accordingly and say so in summary.'),
    '- Every finding needs a concrete failure_scenario: specific inputs or state leading to a specific wrong',
    '  result. "This is fragile", "consider extracting", "could be clearer" are NOT findings — drop them.',
    '- Style, naming and formatting are not findings unless the repo\'s own documented convention is violated.',
    '- clean:true ONLY if you read the whole diff' + (HAS_CHECKS && hunt ? ', ran the check and saw it pass,' : '') + (trace ? ', traced every requirement' : '') + ' and found nothing meeting that bar. Say so in summary.',
    '- You review. You do not fix, and you do not commit.',
    (roundLabel ? '\nThis is ' + roundLabel + '.' : ''),
  ].join('\n')
}

// Finding ids are namespaced by the review that raised them ("r0:F1", "r1:F1"): every
// reviewer numbers from F1, and a round-1 handed-off F3 used to be conflated with a
// brand-new F3 from the re-review. `re_raises` (set by a re-review) refers to these ids.
function stampReview(rev, n) {
  if (!rev) return rev
  const judged = judgeReview(rev, HAS_CHECKS)
  const here = judged.findings.map((f) => ({ ...f, ...(f.file ? { file: relativeTo(f.file, ROOT) } : {}), ...(Array.isArray(f.files) ? { files: f.files.map((x) => relativeTo(x, ROOT)) } : {}) }))
  return { ...judged, findings: namespaced('r' + n, here) }
}

phase('Review')
if (!budgetLeft(40000)) return outOfBudget('review', { never_ran: neverRan, not_implemented: notImplemented, implementation: implReports })
function reviewLane(lens, label, roundLabel, extra) {
  return callAgent(reviewPrompt(lens, roundLabel, extra), { label: label, phase: 'Review', row: 'review', ...(lens === 'trace' ? settingFor('trace') : settingFor('hunt', HUNT_KEY)), schema: REVIEW_SCHEMA })
}
// A half that returned nothing after its fallback is not the end of the review, but the
// run cannot be clean on the other half alone unless a later full re-review covers it.
let halfReviewed = null
let review
if (REVIEW_LENSES === 1) {
  const all = await reviewLane('all', 'adversary:r0', 'the first review', '')
  review = stampReview(all && withCoverageFindings(all, ''), 0)
} else {
  const [hunt, trace] = await parallel([
    () => reviewLane('hunt', 'adversary:r0', 'the first review', ''),
    () => reviewLane('trace', 'requirements:r0', 'the first review', ''),
  ])
  if (Boolean(hunt) !== Boolean(trace)) {
    halfReviewed = hunt ? 'the requirement trace' : 'the defect hunt, which is also the only lane that runs the check'
    log('WARNING: ' + halfReviewed + ' returned nothing after its fallback — the first review is half a review')
  }
  review = stampReview(mergeReviews(trace, hunt), 0)
}
const firstReview = review
// True when the LAST review lane (first or a re-review) returned nothing after its
// fallback. Then nothing is known to be closed and the result says so, loudly.
let reviewMissing = !review
if (reviewMissing) log('WARNING: the adversarial review returned nothing after the fallback — this work is UNREVIEWED')

// ---------------------------------------------------------------------------
// Phase 4 — Patch rounds. Stops the moment a review comes back clean.
// ---------------------------------------------------------------------------
const rounds = []
let round = 0

while (
  round < MAX_ROUNDS &&
  review &&
  review.clean !== true &&
  Array.isArray(review.findings) &&
  review.findings.length > 0
) {
  if (!budgetLeft(60000)) {
    log('stopping before patch round ' + (round + 1) + ': ' + Math.round(budget.remaining() / 1000) + 'k tokens left in budget')
    break
  }
  round++
  phase('Patch')

  const ranked = [...review.findings].sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
  const eligible = ranked.filter((f) => severityRank(f.severity) <= severityRank(PATCH_SEVERITY))
  const handedOff = ranked.filter((f) => severityRank(f.severity) > severityRank(PATCH_SEVERITY))
  if (eligible.length === 0) {
    round--
    log('no finding at or above "' + PATCH_SEVERITY + '" — nothing to auto-patch; ' + handedOff.length +
      ' finding(s) handed to the orchestrator: ' + handedOff.map((f) => f.id).join(', '))
    break
  }
  const take = eligible.slice(0, MAX_PATCH_PER_ROUND)
  const deferred = eligible.slice(MAX_PATCH_PER_ROUND)
  log('round ' + round + ': patching ' + take.length + ' finding(s)' +
    (deferred.length ? ', DEFERRING ' + deferred.length + ' — ' + deferred.map((f) => f.id).join(', ') : '') +
    (handedOff.length ? '; ' + handedOff.length + ' below "' + PATCH_SEVERITY + '" handed to the orchestrator' : ''))

  // Findings that name the same file form a group; groups run in parallel.
  // No per-patch verifier: the re-review reads every patch diff, judges whether the
  // finding is genuinely closed and runs the check — the same verdict the verifier
  // gave, re-derived, so the verifier was a second serial lane per patch for nothing.
  // One patcher per group, not per finding: findings that share a file usually share a cause,
  // the first patcher's edit is the second one's surprise, and each cold agent re-reads the
  // same file. (Measured: 173 blocking findings went into 71 patch rounds and 90 came out,
  // 55 of them new; 39 of those 55 were in files the patches had just changed.)
  const patchGroups = groupByFileConflict(take.map((f) => ({ id: f.id, files: patchFootprint(f), finding: f })))
  log('round ' + round + ': ' + take.length + ' finding(s) in ' + patchGroups.length + ' file-disjoint group(s), one patcher each')

  // A critical finding, or one in a critical slice, gets the patcher more thinking.
  function patchSetting(findings) {
    const critical = findings.some((f) => f.severity === 'critical' || touchesCritical(f, plan.slices))
    return settingFor('patch', critical ? 'critical' : 'normal')
  }

  function patchSome(findings) {
    return callAgent(
        [
          'You are the PATCHER. Fix the review finding' + (findings.length > 1 ? 's below: ' + findings.length + ' of them, which share files, so read them all before you touch anything.' : ' below.'),
          '',
          'THE TASK IN BRIEF (context only; obey every constraint in it):',
          TASK_BRIEF,
          '',
          (SPEC_PATH || PLAN_PATH ? 'What the code is meant to do is in ' + [SPEC_PATH && 'the spec `' + SPEC_PATH + '`', PLAN_PATH && 'the plan `' + PLAN_PATH + '`'].filter(Boolean).join(' and ') +
            '. Read the sections that\ngovern the code you are about to change: a fix that satisfies the finding and breaks the spec is a new finding.\n' : ''),
          'THE FINDING' + (findings.length > 1 ? 'S' : '') + ':',
          JSON.stringify(findings, null, 2),
          '',
          DOCTRINE_DEBUG,
          'HOW PATCHES GO WRONG, from past rounds. Check yours against each before you commit:',
          '- It fixed the example in the finding and left the cause. Search for every other place with the same cause (the same',
          '  helper, pattern or assumption) and fix those too: that is the root cause, not extra scope. Say what you searched',
          '  for in `siblings`.',
          '- It broke a case that worked. Before you edit, list the inputs the code handles correctly today, the ordinary ones',
          '  first; run them again after. A rule you narrow or widen changes more inputs than the one in the finding.',
          '- It added a scan inside a loop. If the code reads input of unbounded size, time it at two sizes, before and after.',
          '- It left words, numbers or recorded results that describe the old behaviour (docs, changelog, help, golden files).',
          'RULES:',
          '- Do not refactor, tidy or improve anything beyond the finding' + (findings.length > 1 ? 's' : '') + ' and that cause.',
          (HAS_CHECKS
            ? '- Add a regression test per finding that FAILS before your fix and PASSES after. Verify both directions if you can.\n' +
            '  If this repo has no test framework, add whatever check it DOES support that would have caught this\n' +
            '  (a lint rule, a validate step, an assertion in an existing script). If nothing is possible, say why\n' +
            '  in regression_test rather than leaving it blank.\n' +
            '- Run the tests you touch as you go, and the check command once, after your last fix. ' + TEST_LINE
            : '- ' + TEST_LINE + ' So there is no regression test to add: explain in regression_test what would have\n' +
            '  caught this if the repo could run anything, and leave checks_passed false rather than implying a pass.'),
          '- Commit BY PATHSPEC: `git add <file>` for each file you edited, then `git commit -m "<message>" -- <file> <file>…`',
          '  naming the same files; one commit per finding where the fixes come apart cleanly. The index is shared with other',
          '  patchers in this tree; `git commit -- <files>` commits only the paths you name. Never `git add -A`, `git add .` or',
          '  `git commit -a`. Commit on the branch checked out here. Do NOT push.',
          '- ' + HYGIENE_RULE + ' The finding id goes in your answer, next to the commit.',
          '- If you believe a finding is WRONG, do not quietly skip it and do not "fix" it anyway: return',
          '  status "disputed" with the concrete evidence that refutes it. An unevidenced dispute will be',
          '  treated as a failure.',
          '- `results` has exactly one entry per finding, under the id you were given. Two findings with one cause get one fix',
          '  and two entries.',
        ].join('\n'),
      { label: 'patch:' + findings.map((f) => f.id).join('+'), phase: 'Patch', row: 'patch', ...patchSetting(findings), schema: PATCH_SCHEMA }
    ).then((p) => {
      const ids = findings.map((f) => f.id)
      return findings.map((f) => ({ finding: f, patch: patchResultFor(p && p.results, f.id, ids) }))
    })
  }

  // A finding the patcher returned nothing for, or reported `failed`, is logged here; it is
  // carried to the orchestrator by collectForOrchestrator either way.
  async function patchGroup(group) {
    const out = []
    for (const some of chunk(group.slices.map((x) => x.finding), MAX_FINDINGS_PER_PATCHER)) {
      for (const p of await patchSome(some)) {
        if (!p.patch || p.patch.status === 'failed') {
          log('patch ' + p.finding.id + ': ' + (p.patch ? 'patcher reported failed' : 'patcher returned nothing'))
        }
        out.push(p)
      }
    }
    return out
  }

  const patched = (await runGroups(patchGroups, WAVE, patchGroup, 'patch wave')).filter(Boolean).flat()

  const done = patched.filter(Boolean)
  rounds.push({ round: round, patched: done, deferred: deferred, handed_off: handedOff })
  log('round ' + round + ': ' + done.filter((p) => p.patch && p.patch.status === 'fixed').length + ' fixed, ' +
    done.filter((p) => p.patch && p.patch.status === 'disputed').length + ' disputed, ' +
    done.filter((p) => !p.patch || p.patch.status === 'failed').length + ' failed')

  phase('Review')
  if (!budgetLeft(40000)) {
    log('stopping before re-review ' + round + ': ' + Math.round(budget.remaining() / 1000) + 'k tokens left in budget — the patches are UNREVIEWED')
    review = null
    reviewMissing = true
    break
  }
  // One agent. It traces the requirements only when no trace has been made yet.
  const again = await reviewLane(REVIEW_LENSES === 1 || halfReviewed ? 'all' : 'recheck', 'adversary:r' + round,
    'review round ' + round + ' of at most ' + MAX_ROUNDS,
    [
      'PATCHES APPLIED SINCE THE LAST REVIEW — the patchers\' own reports; checks_passed is self-reported and',
      'nobody has verified a patch before you. `git show <commit_sha>` each one:',
      JSON.stringify(done.map((p) => ({ finding_id: p.finding.id, claim: p.finding.claim, failure_scenario: p.finding.failure_scenario, patch: p.patch })), null, 2),
      (deferred.length ? 'DEFERRED, NOT PATCHED (already on the orchestrator\'s list; do not re-raise unless a patch made one worse): ' +
        deferred.map((f) => f.id + ' (' + f.claim + ')').join(' | ') : ''),
      (handedOff.length ? 'HANDED TO THE ORCHESTRATOR, NOT PATCHED (below the auto-patch severity; already on their list; do not re-raise unless a patch made one worse): ' +
        handedOff.map((f) => f.id + ' (' + f.claim + ')').join(' | ') : ''),
      '',
      'Two jobs this round, and the second is the one people forget:',
      '(a) Is each patched finding above GENUINELY closed? Read the patch diff: does it close the failure_scenario or',
      '    merely make the symptom go away; does the regression test exercise the scenario, or would it pass on the',
      '    old code? If not closed, raise it again as a finding with `re_raises` set to the earlier id (e.g. "r0:F2")',
      '    so it is not counted twice.',
      '(b) Did the patches themselves introduce anything new? They are the likeliest place for the next defect: run the',
      '    inputs the old code handled, look for the same cause left standing elsewhere, and time anything that loops.',
      'A finding the patcher disputed with sound evidence should NOT be re-raised — say so in summary instead; the',
      'dispute is handed to the orchestrator with its evidence regardless.',
      '',
    ].join('\n'))
  review = stampReview(again && withCoverageFindings(again, ''), round)
  if (again) halfReviewed = null
  reviewMissing = !review
  if (reviewMissing) log('WARNING: re-review ' + round + ' returned nothing after the fallback — the patches are UNREVIEWED')
}
