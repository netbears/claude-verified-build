// ---------------------------------------------------------------------------
// Slice — the plan's tasks become slices. When the engine wrote the plan, its index already
// holds everything a slice is, so the engine converts it and no agent runs. The slicer lane
// is for a finished plan or a bare task the engine did not write.
// ---------------------------------------------------------------------------
phase('Slice')

// The level a task is built at: what its writer said, raised by what the review said and
// found (taskLevel).
const taskLevels = {}
if (AUTO && planDoc) {
  const hits = findingsPerTask(documents.plan_reviews)
  for (const t of planDoc.tasks) {
    const writer = writerTaskOf(t, writerTasks, planDoc.tasks)
    taskLevels[t.n] = taskLevel((writer || t).risk, t.risk, hits[t.n] || 0)
  }
}

const PLAN_INDEX = planDoc
  ? 'THE PLAN DOCUMENT: ' + PLAN_PATH + '\nGlobal Constraints at lines ' + (planDoc.global_constraints_lines || '?') +
    '\nTASKS (one slice each unless a chain must be merged):\n' +
    planDoc.tasks.map((t) => '  Task ' + t.n + ' — ' + t.title + ' — files: ' + (t.files || []).join(', ') + ' — lines ' + t.lines +
      (taskLevels[t.n] ? ' — level ' + taskLevels[t.n].level + (t.risk_why ? ': ' + t.risk_why : '') : '')).join('\n')
  : (PLAN_PATH ? 'THE PLAN DOCUMENT: ' + PLAN_PATH + ' — read it and index its tasks yourself.' : '')

// A plan the engine wrote is converted when its tasks pass the same check the
// orchestrator's slices do; one that fails it (more tasks than maxSlices, a task with no
// title) goes to the slicer, which can merge and repair.
const planSlices = planDoc ? slicesFromPlan(planDoc, PLAN_PATH, SPEC_PATH, taskLevels) : []
const planSliceErrors = planDoc ? sliceArgErrors(planSlices, MAX_SLICES) : []
if (planSliceErrors.length) log('the plan\'s tasks cannot be used as slices as they are, so the slicer runs: ' + planSliceErrors.join('; '))
const PLAN_SLICES = planDoc && !planSliceErrors.length ? planSlices : null

// The orchestrator's slices go to the implementers as given, nothing invented on top; one
// that declares no risk counts as hard. uncovered stays empty — scope the
// orchestrator left out is theirs to know, not a slicer's admission.
let plan
if (SLICES_IN) {
  plan = {
    shared_context: SHARED_CONTEXT_IN,
    task_summary: TASK_SUMMARY_IN,
    slices: SLICES_IN.map((s) => ({
      id: String(s.id).trim(), title: String(s.title).trim(), prompt: String(s.prompt).trim(),
      files: (s.files || []).map((f) => String(f).trim()), done_when: String(s.done_when).trim(),
      ...(s.risk ? { risk: s.risk } : {}),
      ...(s.risk_why ? { risk_why: String(s.risk_why).trim() } : {}),
    })),
    uncovered: [],
    notes: [],
  }
  log('slices: ' + plan.slices.length + ' from the orchestrator — no slicer lane')
} else if (PLAN_SLICES) {
  const gaps = requirementGaps(planDoc.requirements, planDoc.tasks)
  plan = {
    shared_context: String(planDoc.shared_context || '').trim(),
    task_summary: String(planDoc.task_summary || '').trim(),
    slices: PLAN_SLICES,
    uncovered: gaps.unexplained.map((r) => r.id + ' (' + r.where + '): ' + r.text),
    notes: gaps.explained.map((r) => 'left outside the build: ' + r.id + ' — ' + r.text + ' (' + r.not_built_because + ')'),
  }
  log('slices: ' + plan.slices.length + ', one per plan task — no slicer lane; ' + (planDoc.requirements || []).length + ' requirement(s) in the ledger, ' +
    gaps.unexplained.length + ' without a task')
} else {
  plan = await callAgent(
  [
    'You are the SLICER. You do not write the implementation — you map the plan\'s tasks onto slices so that several implementers can work at once without colliding.',
    '',
    'TASK:',
    TASK_TEXT,
    '',
    PLAN_INDEX,
    '',
    'WHAT RECON ALREADY ESTABLISHED — trust this and do not re-derive it:',
    JSON.stringify({
      ecosystem: recon.ecosystem,
      branch: recon.branch,
      base_sha: BASE,
      check_command: CHECK_CMD || null,
      has_executable_checks: HAS_CHECKS,
      other_checks: (recon.verify_commands || []).slice(1),
      layout_notes: recon.layout_notes,
      conventions: recon.conventions,
    }, null, 2),
    '',
    'Do this:',
    '1. Read enough of the repo to plan honestly, building on the recon notes above rather than repeating that work.',
    '   FOLLOW whatever conventions CLAUDE.md / AGENTS.md state.',
    '2. Split the work into at most ' + MAX_SLICES + ' slices. When a plan document is given, ONE TASK = ONE SLICE',
    '   in the plan\'s order, each slice prompt pointing at its task section by path + heading + line range; the',
    '   only reshaping allowed is merging adjacent tasks of a serial chain longer than four.',
    '',
    'The one rule that matters: SLICES MUST BE FILE-DISJOINT. Two slices that touch the same file are run one',
    'after the other instead of at the same time. They each keep their own fresh agent, so the',
    'only thing overlap costs is wall-clock. Declare `files` completely and accurately — under-declaring causes',
    'two agents to edit one file at once, which is the failure mode this whole structure exists to prevent.',
    'Over-declaring costs you time; under-declaring costs you the work.',
    '',
    'Slices that share a file run one after another. If overlap would force MORE THAN FOUR slices into one serial',
    'chain, MERGE adjacent members of that chain into fewer, larger slices (a merged slice still gets one fresh',
    'agent). Every serialised slice pays a fixed cost — a cold agent reading the repo and its spec — so',
    'twelve one-hour-apart micro-slices are slower and dearer than five, and no safer.',
    '',
    'Each slice prompt must be SELF-CONTAINED: its implementer sees only task_summary, shared_context and that',
    'prompt — NOT the full task text. When the task points at a plan or spec document with per-task sections,',
    'give the slice its section as a POINTER (file path + heading + line range) and tell the implementer to read',
    'only that section plus the document\'s global-constraints section, never the whole file. Do not paste the',
    'section into the prompt.',
    'Put anything common (conventions, the check command, where things live, what NOT to touch) in shared_context,',
    'carrying forward the recon notes above so each implementer does not re-read the repo to learn them.',
    'shared_context is also the main cost lever you control. Every implementer starts cold and re-reads the repo',
    'for itself; a fact you establish once here is read once instead of N times. Be generous with it — file',
    'layout, the exact check command, naming conventions, the gotcha that would otherwise cost each agent three',
    'tool calls to rediscover. Terse slices plus a thin shared_context is the expensive shape.',
    '',
    'Slice in whatever unit this repo is actually made of. That is source files for an application, but it may be',
    'modules or environment directories for Terraform, charts for Helm, or migrations for a schema change. What',
    'matters is only that two slices never touch the same file.',
    (HAS_CHECKS
      ? ''
      : '\nThis repo has NOTHING executable to run, so no slice can be proven by running it. Prefer slices whose\n' +
      'correctness is legible in the diff, and note in shared_context that review is the only gate.'),
    '',
    'If some part of the task cannot be sliced or you deliberately left it out, list it in `uncovered`. Do not',
    'silently drop scope — an honest gap is useful, a hidden one is not. `uncovered` is read mechanically: any',
    'entry there makes the run not ok, so it holds ONLY dropped scope — never a caveat, a dependency note or a',
    'sentence saying nothing was dropped. Everything of that kind goes in `notes`.',
    '',
    'Give every slice a `risk`: how likely a capable engineer is to get it wrong at the first try, even with care. It',
    'decides which model writes the slice and how hard it thinks:',
    ...LEVEL_RULE.map((l) => '  - ' + l),
    'Judge the work, not its size or importance; in doubt between two, the higher. Say what makes it so in `risk_why`.',
    (planDoc ? 'The plan\'s tasks are rated already, their review included: a slice has at least the highest level of its tasks. Name\nthose tasks in `tasks`.' : ''),
    '',
    'Write no code. Make no commits.',
  ].join('\n'),
    { label: 'slice', phase: 'Slice', ...settingFor('slice'), row: 'slice', schema: PLAN_SCHEMA }
  )
}

if (!plan || !plan.slices || !plan.slices.length) {
  return { ok: false, stage: 'plan', error: 'planner returned no slices', plan, recon: recon }
}

// The slicer was told the levels; what it was told, the engine checks.
if (planDoc && !PLAN_SLICES) {
  plan.slices = plan.slices.map((s) => {
    const top = (Array.isArray(s.tasks) ? s.tasks : []).filter((n) => taskLevels[n]).sort((a, b) => LEVELS.indexOf(taskLevels[b].level) - LEVELS.indexOf(taskLevels[a].level))[0]
    if (top === undefined || higher(LEVELS, levelOf(s.risk), taskLevels[top].level) === levelOf(s.risk)) return s
    return { ...s, risk: taskLevels[top].level, rated: levelOf(s.risk), raised_because: 'it builds task ' + top + ', which the plan and its review put at that level' }
  })
}

// Without a slicer nobody carried Recon's notes into the shared context, so the engine
// appends them itself: the check command, the layout and the conventions are what every
// cold implementer would otherwise spend three tool calls rediscovering.
const RECON_NOTES = SLICES_IN || PLAN_SLICES
  ? [
    'WHAT RECON ESTABLISHED — trust this and do not re-derive it:',
    'repo: ' + (recon.ecosystem || 'unknown') + ' on branch ' + (recon.branch || '?') + ' @ ' + BASE.slice(0, 8),
    (HAS_CHECKS ? 'check command: ' + CHECK_CMD : 'no executable checks: nothing here can be run, so keep every commit small and legible in the diff'),
    (recon.layout_notes ? 'layout: ' + recon.layout_notes : ''),
    (recon.conventions ? 'conventions (binding): ' + recon.conventions : ''),
  ].filter(Boolean).join('\n')
  : ''
// The orchestrator's context comes first and is honoured on the slicer path too: the
// slicer's shared_context is a cold agent's reading of the repo, the orchestrator's is a
// constraint ("never touch vendor/"), and a constraint silently dropped because the
// slices were left to the engine is the failure the ignore-out-loud rule exists to stop.
const SHARED = SLICES_IN || PLAN_SLICES
  ? [SLICES_IN ? SHARED_CONTEXT_IN : plan.shared_context, RECON_NOTES].filter(Boolean).join('\n\n')
  : [FROM === 'slices' ? SHARED_CONTEXT_IN : '', String(plan.shared_context || '')].filter(Boolean).join('\n\n')
// What implementers and patchers see instead of the full task: every agent that carried
// the whole brief re-read it on every turn (plan C: 53 agents, a 4,200-line plan each).
// The adversary keeps the full TASK — it is the bar, and the adversary is the judge.
const TASK_BRIEF = (FROM === 'slices' ? TASK_SUMMARY_IN : '') || String(plan.task_summary || '').trim() || TASK
// Two-dot: literally "everything added between BASE and HEAD". Three-dot would
// route through merge-base, which is identical while history stays linear and
// quietly different the moment it does not.
const DIFF_CMD = 'git ' + (WORKDIR ? '-C ' + shellWord(WORKDIR) + ' ' : '') + 'diff ' + BASE + '..HEAD'

if (plan.notes && plan.notes.length) log('planner notes: ' + plan.notes.join(' | '))
if (plan.uncovered && plan.uncovered.length) {
  log('planner left uncovered: ' + plan.uncovered.join(' | '))
}

plan.slices = plan.slices.map((s) => ({ ...s, files: (s.files || []).map((f) => relativeTo(f, ROOT)) }))
const groups = groupByFileConflict(plan.slices)
const biggestGroup = longestChain(groups)
// The plan block the cost-gate pause, an out-of-budget stop and the final report carry.
function planReport() {
  return { slices: plan.slices, groups: groups.length, largest_group: biggestGroup, uncovered: plan.uncovered || [], notes: plan.notes || [],
    source: SLICES_IN ? 'orchestrator' : PLAN_SLICES ? 'plan' : 'slicer' }
}
const builtAt = plan.slices.map((x) => levelOf(x.risk))
log(plan.slices.length + ' slice(s) -> ' + groups.length + ' conflict-free group(s) (largest holds ' +
  biggestGroup + '), up to ' + WAVE + ' group(s) at a time; levels: ' +
  LEVELS.filter((l) => builtAt.includes(l)).map((l) => {
    const set = settingFor('implement', l)
    return l + ' x' + builtAt.filter((x) => x === l).length + ' (' + set.model + '/' + set.effort + ')'
  }).join(', '))
for (const x of plan.slices.filter((y) => y.raised_because)) log(x.id + ': raised from ' + x.rated + ' to ' + x.risk + ' — ' + x.raised_because)
if (groups.length === 1 && plan.slices.length > 2) {
  log('WARNING: all ' + plan.slices.length + ' slices merged into ONE group — their declared files overlap ' +
    'transitively, so nothing can run concurrently. Each slice still gets its own agent; this run ' +
    'will be slow, not large.')
}

// ---------------------------------------------------------------------------
// The cost gate — what the rest of the run would cost at API list prices.
// ---------------------------------------------------------------------------
const nSlices = plan.slices.length
// Who reviews the diff: decided here, before the gate, so the estimate prices it.
const REVIEW_LENSES = LENSES_PIN || (AUTO ? lensesFor(FROM, stakes.level, builtAt) : FROM === 'slices' ? 1 : 2)
const HUNT_KEY = huntKey(builtAt)
for (const [job, key] of [...LEVELS.filter((l) => builtAt.includes(l)).map((l) => ['implement', l]), ['patch', 'normal'], ['trace'], ['hunt', HUNT_KEY]]) {
  const noFable = await fableLost(job, key)
  if (noFable) return noFable
}
// Measured over 107 reviewed runs: 0.66 blocking findings per slice where nobody had
// written a design, 0.10 to 0.30 where somebody had. Two at least, because the second
// first-review lens is new and exists to find more.
const perSlice = PATCH_SEVERITY === 'critical' ? 0.1 : (FROM === 'slices' ? 0.66 : 0.3) * (PATCH_SEVERITY === 'minor' ? 2 : 1)
const patchedPerRound = Math.min(MAX_PATCH_PER_ROUND, Math.max(2, Math.round(nSlices * perSlice)))
const aheadLanes = [
  ...builtAt.map((l) => ({ row: 'implement', name: 'implement_' + l, ...settingFor('implement', l), size: LEVEL_SIZE[l] })),
  ...(REVIEW_LENSES === 2 ? [{ row: 'review', ...settingFor('trace') }] : []),
  { row: 'review', ...settingFor('hunt', HUNT_KEY), n: 1 + MAX_ROUNDS },
  { row: 'patch', ...settingFor('patch', builtAt.includes('critical') ? 'critical' : 'normal'), n: MAX_ROUNDS * patchedPerRound },
]
const est = estimateRun(PROFILE, PRICES, spentLanes, aheadLanes)
const estimate = {
  currency: 'USD',
  basis: 'Anthropic first-party API list prices (a non-subscription licence), read 2026-12-22; per-agent token profile measured over 117 runs, 2026-11-20..12-22. Subscription users are not billed per token: this is the size of the run at list prices.',
  prices_per_mtok: PRICES,
  slices: nSlices,
  slices_by_level: Object.fromEntries(LEVELS.filter((l) => builtAt.includes(l)).map((l) => [l, builtAt.filter((x) => x === l).length])),
  patch_rounds: MAX_ROUNDS,
  expected_patched_findings_per_round: patchedPerRound,
  spent_so_far_usd: est.spent_usd,
  ahead_usd: est.ahead_usd,
  ahead_low_usd: +(est.ahead_usd * 0.6).toFixed(2),
  ahead_high_usd: +(est.ahead_usd * 1.6).toFixed(2),
  total_expected_usd: +(est.spent_usd + est.ahead_usd).toFixed(2),
  of_which_from_unmeasured_assumptions_usd: est.assumed_usd,
  output_tokens_actually_spent_this_turn: budget.spent(),
  breakdown: est.lines,
  note: 'The low/high band is a fixed 0.6x-1.6x of the expected figure: over 79 planned runs the middle 80% of actual costs lay between 0.63x and 1.45x of what per-lane averages predict. Rows marked measured:false run on a model or at an effort no past run used, or do a job that changed in v2.0.0. A fallback lane and a slice handed back to a stronger agent (2% of past slices ended unfinished) are not in the figure; the final result names both.',
}
log('COST ESTIMATE at API list prices: ~$' + est.spent_usd + ' spent so far, ~$' + est.ahead_usd +
  ' ahead ($' + estimate.ahead_low_usd + '–$' + estimate.ahead_high_usd + ') for ' + nSlices + ' slice(s), ' +
  MAX_ROUNDS + ' patch round(s); total ~$' + estimate.total_expected_usd)
// maxUsd only ever passes a FINITE total: a broken price table must pause, not wave through.
const withinCeiling = MAX_USD !== null && Number.isFinite(estimate.total_expected_usd) && estimate.total_expected_usd <= MAX_USD
if (!APPROVE_ESTIMATE && !withinCeiling) {
  log('PAUSED at the cost gate — relaunch with approveEstimate:true (or maxUsd) to build')
  return {
    ok: true,
    paused: true,
    stage: 'estimate',
    workdir: ROOT || null,
    estimate: estimate,
    how_to_resume: 'Show the user the estimate (expected, the low–high band, what is measured vs assumed) and ask whether to ' +
      'proceed. On yes, relaunch this workflow with the SAME script and resumeFromRunId, and args identical plus ' +
      'approveEstimate:true (or maxUsd:<their ceiling>). Every agent before this gate replays from cache. On no, stop: the ' +
      'documents are ' + (TRACK_DOCS ? 'committed on the branch' : 'in .verified-build/, outside git (copy them before the checkout goes)') + ' and nothing has been implemented.',
    // What was decided and why, for the user to see before the build: any of it can be pinned
    // on the relaunch. coder, codeJudge and reviewLenses replay everything up to here.
    auto: autoReport(plan.slices),
    plan: planReport(),
    documents: documentsReport(),
    recon: recon,
  }
}
