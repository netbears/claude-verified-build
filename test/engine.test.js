'use strict'
// Runs the WHOLE engine with the Workflow runtime stubbed: agent() answers from a table
// keyed by label, parallel() behaves like the real one (a thrown thunk becomes null),
// budget has no ceiling. This is the wiring test — every return shape the skill tells
// the orchestrator to read is asserted here, without spending a token.
const test = require('node:test')
const assert = require('node:assert/strict')
const { SRC } = require('./load-helpers')

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
const BODY = SRC.replace(/^export const meta = /m, 'const meta = ')
const engine = new AsyncFunction('args', 'agent', 'parallel', 'pipeline', 'log', 'phase', 'budget', BODY)

const SHA = 'a'.repeat(40)
const RECON = {
  is_git_repo: true, head_sha: SHA, branch: 'feat/x', is_trunk: false, dirty: false, ecosystem: 'node/node:test',
  verify_commands: [{ kind: 'test', command: 'node --test', source: 'package.json', verified_runs: true }],
  primary_check_cmd: 'node --test', has_executable_checks: true, today: '2026-09-11', docs_layout: '', conventions: '', layout_notes: '',
}
const SLICES = [
  { id: 's1', title: 'a', prompt: 'do a', files: ['src/a.js'], done_when: 'a' },
  { id: 's2', title: 'b', prompt: 'do b', files: ['src/b.js'], done_when: 'b' },
]
// The plan index as the writer (or the re-measure) reports it: t1 is hard, t2 routine.
const REQS = [{ id: 'R1', text: 'slugs are lower case', where: 'sec 2' }, { id: 'R2', text: 'the README names it', where: 'sec 3' }]
const TASKS = [
  { n: 1, title: 'a', files: ['src/a.js'], lines: '10-40', covers: ['R1'], risk: 'hard', done_when: 'a' },
  { n: 2, title: 'b', files: ['src/b.js'], lines: '41-80', covers: ['R2'], risk: 'routine', done_when: 'b' },
]

const patched = (label, over) => ({ results: label.replace(/:fb-\w+$/, '').split(':').slice(1).join(':').split('+').map((id) => (
  { finding_id: id, status: 'fixed', commit_sha: 'c9', regression_test: 't', checks_passed: true, notes: '', ...((over || {})[id] || {}) })) })

// The default table. A test overrides entries by label (the ':fb-model' suffix is
// stripped before lookup, so a fallback lane answers like its primary unless told).
function table(over) {
  const t = {
    'probe:sonnet': { ok: true },
    'probe:opus': { ok: true },
    recon: RECON,
    spec: { path: 'docs/specs/2026-09-11-x.md', slug: 'x', classification: 'bounded', title: 'x', summary: 's',
      decisions: [{ question: 'q', decision: 'd', why: 'w' }], open_questions: [], commit_sha: 's1' },
    'spec-review:r1': { status: 'issues_found', findings: [{ id: 'F1', severity: 'major', where: 'sec 2', claim: 'wrong', evidence: 'line 3', fix: 'say X', disposition: 'folded', changed: 'said X' }], commit_sha: 's2',
      document_diff_stat: ' docs/specs/2026-09-11-x.md | 4 ++--', summary: 'one, folded' },
    'plan-doc': { path: 'docs/plans/2026-09-11-x.md', title: 'x', commit_sha: 'p1', global_constraints_lines: '5-9',
      requirements: REQS, tasks: TASKS, task_summary: 'brief', shared_context: 'ctx',
      decisions: [{ question: 'order', decision: 'a first', why: 'b consumes a' }] },
    'plan-review:r1': { status: 'approved', findings: [], commit_sha: '', summary: 'fine' },
    'spec-answers': { folded: [], refuted: [], commit_sha: 'a1', summary: 'answers recorded' },
    'plan-answers': { folded: [], refuted: [], commit_sha: 'a2', summary: 'answers recorded' },
    slice: { shared_context: 'ctx', task_summary: 'brief', slices: SLICES, uncovered: [] },
    'impl:*': (label) => ({ slice_results: [{ id: label.split(':')[1], status: 'done', commit_sha: 'c1', files_touched: [], checks_run: 'node --test', checks_passed: true, notes: '' }] }),
    'adversary:r0': { clean: false, diff_reviewed: true, executed: true, commands_run: 'node --test', output_tail: 'ok', summary: 'two', findings: [
      { id: 'F1', severity: 'major', file: 'src/a.js', claim: 'bug', failure_scenario: 'x -> crash' },
      { id: 'F2', severity: 'minor', file: 'src/b.js', claim: 'nit', failure_scenario: 'y -> wrong' },
    ] },
    'requirements:r0': { clean: true, diff_reviewed: true, executed: false, findings: [], summary: 'all there', coverage: [
      { id: 'R1', requirement: 'slugs are lower case', status: 'met', evidence: 'src/a.js:3' },
      { id: 'R2', requirement: 'the README names it', status: 'met', evidence: 'README.md:9' }] },
    // One patcher answers for every finding in its label ("patch:r0:F1+r0:F3").
    'patch:*': (label) => patched(label),
    'adversary:r1': { clean: true, diff_reviewed: true, executed: true, commands_run: 'node --test', output_tail: 'ok', findings: [], summary: 'clean' },
  }
  return Object.assign(t, over || {})
}

// `opt.dead`: models this account cannot use. `opt.budget`: the turn's token budget.
async function run(args, over, opt) {
  const calls = []
  const logs = []
  const t = table(over)
  const agent = async (prompt, opts) => {
    const label = (opts && opts.label) || 'agent'
    const base = label.replace(/:fb-\w+$/, '')
    calls.push({ label, model: opts && opts.model, prompt, opts })
    if (opt && opt.dead && opt.dead.includes(opts.model)) return null
    let hit = Object.prototype.hasOwnProperty.call(t, base) ? t[base] : undefined
    if (hit === undefined) {
      const star = Object.keys(t).find((k) => k.endsWith('*') && base.startsWith(k.slice(0, -1)))
      hit = star ? t[star] : undefined
    }
    if (hit === undefined) throw new Error('no canned answer for ' + label)
    if (typeof hit === 'function') return hit(label, prompt, opts)
    if (hit instanceof Error) throw hit
    return hit
  }
  const parallel = (thunks) => Promise.all(thunks.map((fn) => Promise.resolve().then(fn).catch(() => null)))
  const pipeline = () => { throw new Error('pipeline is not used by the engine') }
  const budget = { total: null, spent: () => 0, remaining: () => Infinity, ...((opt && opt.budget) || {}) }
  const out = await engine(args, agent, parallel, pipeline, (m) => logs.push(String(m)), () => {}, budget)
  return { out, calls, logs, labels: calls.map((c) => c.label) }
}

const BASE_ARGS = { task: 'Add a slugify helper with tests.' }
// A finished plan somebody else wrote: no document lanes, the slicer cuts it into s1 and s2.
const SLICED = { task: 'docs/plans/2026-09-11-x.md', from: 'plan', approveEstimate: true }

test('first launch: probes, recon, the documents, then pauses at the cost gate with a finite estimate', async () => {
  const { out, labels } = await run(BASE_ARGS)
  assert.equal(out.paused, true)
  assert.equal(out.stage, 'estimate')
  assert.ok(Number.isFinite(out.estimate.total_expected_usd) && out.estimate.total_expected_usd > 0)
  assert.ok(out.estimate.breakdown['done:probe'])
  assert.deepEqual(labels.slice(0, 3).sort(), ['probe:opus', 'probe:sonnet', 'recon'])
  assert.ok(labels.includes('spec') && labels.includes('spec-review:r1'))
  assert.ok(labels.includes('plan-doc') && labels.includes('plan-review:r1'))
  assert.ok(!labels.some((l) => /-fold:|decision-record/.test(l)), 'no separate fold-in author and no recorder: ' + labels.join(','))
  assert.ok(!labels.includes('plan-index'), 'an approved plan review commits nothing, so the plan is not re-measured')
  assert.ok(!labels.some((l) => /-edit:/.test(l)), 'a review that committed its fold-in, or approved, needs no editor: ' + labels.join(','))
  assert.equal(labels[labels.length - 1], 'plan-review:r1')
  assert.ok(!labels.includes('slice'), 'the plan the engine wrote is already cut into tasks: no slicer lane')
  assert.equal(out.plan.source, 'plan')
  assert.ok(!labels.some((l) => l.startsWith('impl:')), 'nothing implemented before approval')
})

test('a plan review that folds a finding in re-measures the plan and keeps the writer\'s decisions', async () => {
  const { out, labels, calls } = await run(BASE_ARGS, {
    'plan-review:r1': { status: 'issues_found', findings: [
      { id: 'F1', severity: 'major', where: 'Task 2', claim: 'range off', evidence: 'sed', fix: 'fix', disposition: 'folded', changed: 'fixed the range' },
      { id: 'F2', severity: 'minor', where: 'Task 1', claim: 'wrong', evidence: 'grep', fix: 'x', disposition: 'withdrawn', changed: 'the owner decided this in spec §3' }], commit_sha: 'p2',
      document_diff_stat: ' docs/plans/2026-09-11-x.md | 6 +++---', summary: 'one folded, one withdrawn' },
    'plan-index': { path: 'docs/plans/2026-09-11-x.md', title: 'x', commit_sha: 'p2', global_constraints_lines: '5-9', requirements: REQS,
      tasks: [{ ...TASKS[0], lines: '10-44' }, { ...TASKS[1], lines: '45-90' }] },
  })
  assert.ok(labels.includes('plan-index'))
  assert.equal(calls.find((c) => c.label === 'plan-index').model, 'sonnet')
  assert.match(out.plan.slices[1].prompt, /45-90/, 'the slices are cut from the re-measured plan')
  assert.equal(out.documents.plan.task_summary, 'brief', 'what only the writer reported survives the re-measure')
  assert.equal(out.documents.plan.tasks[1].lines, '45-90')
  assert.equal(out.documents.plan.decisions.length, 1)
  assert.ok(out.estimate.breakdown['done:plan_index'])
  assert.ok(out.documents.decisions.some((d) => d.stage === 'plan-fold' && /folded in/.test(d.decision)))
  assert.ok(out.documents.decisions.some((d) => d.stage === 'plan-fold' && /withdrawn/.test(d.decision) && /owner decided/.test(d.why)))
  assert.deepEqual(out.documents.plan_reviews[0].fold, { folded: ['F1'], refuted: [{ id: 'F2', evidence: 'the owner decided this in spec §3' }], commit_sha: 'p2', summary: 'one folded, one withdrawn' })
})

test('a partial price override still yields a finite total, and maxUsd passes only a finite total', async () => {
  const a = await run({ ...BASE_ARGS, prices: { sonnet: { in: 3 } } })
  assert.ok(Number.isFinite(a.out.estimate.total_expected_usd))
  const b = await run({ ...BASE_ARGS, prices: { sonnet: { in: 3 } }, maxUsd: 100000 })
  assert.equal(b.out.paused, false, 'a finite total under the ceiling passes the gate')
})

test('approved run: implements, reviews, patches the major, re-reviews clean, hands the minor to the orchestrator', async () => {
  const { out, labels } = await run({ ...BASE_ARGS, approveEstimate: true })
  assert.ok(!labels.some((l) => l.startsWith('verify:')), 'no per-slice or per-patch verifier lane exists: ' + labels.join(','))
  assert.ok(labels.indexOf('adversary:r0') > labels.indexOf('impl:t2'), 'the adversary runs straight after the implementers')
  assert.equal(out.ok, true)
  assert.equal(out.paused, false)
  assert.equal(out.review_missing, false)
  assert.equal(out.final_review.clean, true)
  assert.deepEqual(out.never_ran, [])
  assert.deepEqual(out.not_implemented, [])
  assert.deepEqual(out.lane_errors, [])
  assert.ok(labels.includes('patch:r0:F1'), 'the major is patched under its namespaced id')
  assert.ok(!labels.includes('patch:r0:F2'), 'the minor is not auto-patched')
  assert.deepEqual(out.for_orchestrator.map((f) => f.id), ['r0:F2'])
  assert.match(out.for_orchestrator[0].source, /handed off/)
  assert.equal(out.for_orchestrator_by_severity.minor, 1)
  assert.equal(out.documents.decision_record, undefined, 'no consolidated recorder')
  const stages = out.documents.decisions.map((d) => d.stage)
  assert.ok(stages.includes('spec') && stages.includes('spec-fold') && stages.includes('plan'), 'fold-ins are on the record: ' + stages)
  assert.deepEqual(out.documents.plan.decisions.length, 1, 'the re-measure keeps the plan writer\'s decisions')
  assert.equal(out.models.fallbacks.used.length, 0)
})

test('a probe that returns nothing stops the run before recon', async () => {
  const { out, labels } = await run(BASE_ARGS, { 'probe:opus': null })
  assert.equal(out.ok, false)
  assert.equal(out.stage, 'probe')
  assert.match(out.error, /opus/)
  assert.ok(!labels.includes('recon'))
})

test('a probe that throws is reported the same way, and probeModels:false skips the probe', async () => {
  const { out } = await run(BASE_ARGS, { 'probe:sonnet': new Error('model not permitted') })
  assert.equal(out.stage, 'probe')
  assert.match(out.error, /sonnet/)
  const { labels } = await run({ ...BASE_ARGS, probeModels: false })
  assert.ok(!labels.some((l) => l.startsWith('probe:')))
  assert.equal(labels[0], 'recon')
})

test('a probe that answers ok:false still proves the model usable: the run goes on to recon', async () => {
  // The Workflow harness frames every lane's prompt as script output that must yield to the
  // relayed user request; a model can read the probe as conflicting with that request and
  // answer ok:false. It answered, so it is usable. Only nothing or a throw is a dead model.
  const { out, labels, logs } = await run(BASE_ARGS, { 'probe:sonnet': { ok: false } })
  assert.notEqual(out.stage, 'probe')
  assert.ok(labels.includes('recon'), 'recon ran after the probe')
  assert.ok(logs.some((l) => /probe: sonnet and opus answered/.test(l)), 'the probe log names both models as answered')
})

test('recon gates: dirty tree and trunk stop the run with stage recon', async () => {
  const d = await run(BASE_ARGS, { recon: { ...RECON, dirty: true, dirty_summary: ' M a.js' } })
  assert.equal(d.out.ok, false); assert.equal(d.out.stage, 'recon'); assert.match(d.out.error, /dirty/)
  const t = await run(BASE_ARGS, { recon: { ...RECON, is_trunk: true, branch: 'main' } })
  assert.equal(t.out.stage, 'recon'); assert.match(t.out.error, /trunk/)
  const g = await run({ ...BASE_ARGS, allowDirty: true, allowTrunk: true }, { recon: { ...RECON, dirty: true, is_trunk: true } })
  assert.equal(g.out.paused, true)
})

test('an owner question pauses the spec stage; the resume records the answer and reaches the cost gate', async () => {
  const withQ = { spec: { ...table().spec, open_questions: [{ id: 'Q1', question: 'Delete old rows?', options: [
    { label: 'yes', consequence: 'data gone' }, { label: 'no', consequence: 'kept' }], recommended: 'no', why: 'reversible' }] } }
  const p = await run(BASE_ARGS, withQ)
  assert.equal(p.out.paused, true)
  assert.equal(p.out.stage, 'spec')
  assert.deepEqual(p.out.questions.map((q) => q.id), ['spec:Q1'])
  assert.ok(!p.labels.includes('plan-doc'))
  const r = await run({ ...BASE_ARGS, answers: [{ id: 'spec:Q1', answer: 'yes' }] }, withQ)
  assert.equal(r.out.stage, 'estimate')
  assert.ok(r.labels.includes('spec-answers'))
  const planPrompt = r.calls.find((c) => c.label === 'plan-doc').prompt
  assert.match(planPrompt, /OWNER'S ANSWERS/)
  assert.equal(r.out.documents.decisions.find((d) => d.why === "the owner's answer").decision, 'yes')
  const auto = await run({ ...BASE_ARGS, pauseForOwner: false }, withQ)
  assert.equal(auto.out.stage, 'estimate')
  assert.match(auto.out.documents.decisions.find((d) => d.stage === 'spec' && /owner not asked/.test(d.decision)).decision, /^no/)
})

test('recon asks the owner before the spec is written; the writer gets the answers and no answers lane runs', async () => {
  const q = { id: 'Q1', question: 'Keep the legacy endpoint?', options: [
    { label: 'keep', consequence: 'two code paths' }, { label: 'drop', consequence: 'old clients break' }], recommended: 'keep', why: 'reversible' }
  const withQ = { recon: { ...RECON, owner_questions: [q] } }
  const p = await run(BASE_ARGS, withQ)
  assert.equal(p.out.paused, true)
  assert.equal(p.out.stage, 'idea')
  assert.equal(p.out.document, null)
  assert.deepEqual(p.out.questions.map((x) => x.id), ['idea:Q1'])
  assert.ok(!p.labels.includes('spec'), 'the spec writer must not run before the owner answers')
  const r = await run({ ...BASE_ARGS, answers: [{ id: 'idea:Q1', answer: 'drop' }] }, withQ)
  assert.equal(r.out.stage, 'estimate')
  assert.equal(r.calls.find((c) => c.label === 'recon').prompt, p.calls.find((c) => c.label === 'recon').prompt, 'recon replays from cache: its prompt never carries the answers')
  const specPrompt = r.calls.find((c) => c.label === 'spec').prompt
  assert.match(specPrompt, /OWNER HAS ALREADY ANSWERED/)
  assert.match(specPrompt, /"answer": "drop"/)
  assert.match(specPrompt, /Decisions taken by the owner/)
  assert.ok(!r.labels.includes('spec-answers'), 'an answer given before the spec needs no author lane to record it')
  assert.match(r.calls.find((c) => c.label === 'plan-doc').prompt, /"id": "idea:Q1"/)
  assert.equal(r.out.documents.questions.find((x) => x.id === 'idea:Q1').answered, true)
  const auto = await run({ ...BASE_ARGS, pauseForOwner: false }, withQ)
  assert.equal(auto.out.stage, 'estimate')
  assert.match(auto.calls.find((c) => c.label === 'spec').prompt, /OWNER WAS NOT ASKED[\s\S]*"recommended": "keep"/)
  assert.match(auto.out.documents.decisions.find((d) => d.stage === 'idea').decision, /^keep/)
})

test('recon maps where the task lands and the spec writer starts from that map', async () => {
  const touch = [{ path: 'src/a.js', lines: '10-20', why: 'the entry point the idea extends' }, { path: 'test/a.test.js', lines: '', why: 'covers it' }]
  const { calls } = await run(BASE_ARGS, { recon: { ...RECON, touchpoints: touch } })
  const reconPrompt = calls.find((c) => c.label === 'recon').prompt
  assert.match(reconPrompt, /WHERE THE TASK LANDS/)
  assert.match(reconPrompt, /owner_questions/)
  const specPrompt = calls.find((c) => c.label === 'spec').prompt
  assert.match(specPrompt, /WHERE THE TASK LANDS/)
  assert.match(specPrompt, /- src\/a\.js:10-20 — the entry point the idea extends/)
  assert.match(specPrompt, /- test\/a\.test\.js — covers it/)
  const bare = await run(BASE_ARGS)
  assert.doesNotMatch(bare.calls.find((c) => c.label === 'spec').prompt, /WHERE THE TASK LANDS/)
  const fromSpec = await run({ task: 'docs/specs/2026-09-11-x.md', from: 'spec' }, { recon: { ...RECON, owner_questions: [{ id: 'Q1', question: 'x?', options: [
    { label: 'a', consequence: 'c' }, { label: 'b', consequence: 'd' }], recommended: 'a', why: 'w' }] } })
  assert.doesNotMatch(fromSpec.calls.find((c) => c.label === 'recon').prompt, /WHERE THE TASK LANDS/, 'a finished document needs no interview')
  assert.equal(fromSpec.out.stage, 'estimate', 'recon questions are ignored when the run starts from a document')
})

test('the answers prompt is byte-identical whatever order the orchestrator passes the answers in', async () => {
  const withQ = { spec: { ...table().spec, open_questions: [
    { id: 'Q1', question: 'a?', options: [{ label: 'x', consequence: 'c' }, { label: 'y', consequence: 'd' }], recommended: 'x', why: 'w' },
    { id: 'Q2', question: 'b?', options: [{ label: 'x', consequence: 'c' }, { label: 'y', consequence: 'd' }], recommended: 'x', why: 'w' },
  ] } }
  const a = await run({ ...BASE_ARGS, answers: [{ id: 'spec:Q1', answer: 'x' }, { id: 'spec:Q2', answer: 'y' }] }, withQ)
  const b = await run({ ...BASE_ARGS, answers: [{ id: 'spec:Q2', answer: 'y' }, { id: 'spec:Q1', answer: 'x' }] }, withQ)
  assert.equal(a.calls.find((c) => c.label === 'spec-answers').prompt, b.calls.find((c) => c.label === 'spec-answers').prompt)
})

test('slices keep the plan order inside a chain and the bridging slice runs last', async () => {
  const three = [...SLICES, { id: 's3', title: 'c', prompt: 'do c', files: ['src/a.js', 'src/b.js'], done_when: 'c' }]
  const { labels } = await run(SLICED, { slice: { shared_context: 'ctx', task_summary: 'brief', slices: three, uncovered: [] } })
  assert.deepEqual(labels.filter((l) => l.startsWith('impl:')), ['impl:s1', 'impl:s2', 'impl:s3'])
})

test('an implementer that throws is a recorded lane error, not a dropped group, and the run still reports', async () => {
  const { out, labels } = await run({ ...SLICED, fallback: false }, { 'impl:s2': new Error('budget exhausted') })
  assert.equal(out.ok, false, 'a slice nobody implemented is not a successful run')
  assert.deepEqual(out.not_implemented, ['s2'])
  assert.deepEqual(out.never_ran, [])
  assert.equal(out.lane_errors.length, 1)
  assert.match(out.lane_errors[0].error, /budget/)
  assert.ok(labels.includes('adversary:r0'), 'the adversary still reviews what did land')
})

test('opus writes and reviews both documents, and a lost writer falls back to fable', async () => {
  const { out, calls } = await run(BASE_ARGS, { spec: (label) => (label.endsWith(':fb-fable') ? table().spec : null) })
  const modelOf = (l) => calls.find((c) => c.label === l).model
  assert.equal(modelOf('spec'), 'opus')
  assert.equal(modelOf('spec:fb-fable'), 'fable')
  for (const l of ['spec-review:r1', 'plan-doc', 'plan-review:r1']) assert.equal(modelOf(l), 'opus', l)
  assert.equal(out.estimate.breakdown['done:spec'].model, 'fable', 'what was spent is priced on the model that did the work')
  assert.equal(out.estimate.breakdown['done:plan_doc'].model, 'opus')
})

// The document tiers. Defaults are asserted above; these four cover the override:
// which lanes move, which do not, that the estimate is priced on what will actually run,
// that the top tier still has somewhere to fall back to, and that a typo is refused.
const RAISED = { docWriter: 'fable', docJudge: 'fable' }
const SPEC_Q = { spec: { ...table().spec, open_questions: [{ id: 'Q1', question: 'Delete old rows?',
  options: [{ label: 'yes', consequence: 'data gone' }, { label: 'no', consequence: 'kept' }], recommended: 'no', why: 'reversible' }] } }

test('docWriter and docJudge move the five document lanes and leave the code lanes pinned', async () => {
  const { out, calls, labels } = await run({ ...BASE_ARGS, ...RAISED, approveEstimate: true, answers: [{ id: 'spec:Q1', answer: 'yes' }] },
    { ...SPEC_Q, 'probe:fable': { ok: true } })
  const modelOf = (l) => calls.find((c) => c.label === l).model
  assert.deepEqual(labels.filter((l) => l.startsWith('probe:')).sort(), ['probe:fable', 'probe:opus', 'probe:sonnet'])
  assert.deepEqual([modelOf('spec'), modelOf('plan-doc')], ['fable', 'fable'])
  assert.deepEqual([modelOf('spec-review:r1'), modelOf('plan-review:r1'), modelOf('spec-answers')], ['fable', 'fable', 'fable'])
  assert.deepEqual([modelOf('recon'), modelOf('impl:t1'), modelOf('impl:t2'), modelOf('patch:r0:F1')], ['sonnet', 'opus', 'sonnet', 'opus'],
    'the code lanes keep their own routing')
  assert.deepEqual([modelOf('adversary:r0'), modelOf('requirements:r0'), modelOf('adversary:r1')], ['opus', 'opus', 'opus'], 'the code judge is untouched')
  assert.deepEqual([out.models.spec, out.models.plan, out.models.doc_review, out.models.owner_answers], ['fable', 'fable', 'fable', 'fable'])
  assert.deepEqual([out.models.implement, out.models.review], ['auto', 'opus'])
  assert.deepEqual(out.models.probed, ['sonnet', 'opus', 'fable'])
})

test('the cost gate prices the document lanes the caller asked for, not the default ones', async () => {
  const base = await run(BASE_ARGS)
  const up = await run({ ...BASE_ARGS, ...RAISED }, { 'probe:fable': { ok: true } })
  for (const k of ['done:spec', 'done:plan_doc']) assert.equal(up.out.estimate.breakdown[k].model, 'fable')
  for (const k of ['done:doc_review', 'done:plan_review']) assert.equal(up.out.estimate.breakdown[k].model, 'fable')
  assert.equal(up.out.estimate.breakdown['ahead:implement_hard'].model, 'opus')
  assert.equal(up.out.estimate.breakdown['ahead:implement_routine'].model, 'sonnet')
  assert.ok(up.out.estimate.spent_so_far_usd > base.out.estimate.spent_so_far_usd * 1.5,
    'the front half is materially dearer: ' + base.out.estimate.spent_so_far_usd + ' -> ' + up.out.estimate.spent_so_far_usd)
  assert.equal(up.out.estimate.ahead_usd, base.out.estimate.ahead_usd, 'the back half is unchanged')
})

test('a document lane on the top tier still falls back instead of losing the gate', async () => {
  const { out, labels } = await run({ ...BASE_ARGS, ...RAISED, approveEstimate: true }, { 'probe:fable': { ok: true },
    'spec-review:r1': (label) => (label.endsWith(':fb-opus') ? table()['spec-review:r1'] : null) })
  assert.ok(labels.includes('spec-review:r1:fb-opus'))
  assert.deepEqual(out.models.fallbacks.used, [{ label: 'spec-review:r1', primary: 'fable', fallback: 'opus' }])
  assert.equal(out.ok, true, 'the spec review was not lost, so the run went the whole way')
  assert.ok(out.documents.spec_reviews[0].review, 'the fallback lane\'s verdict is the round\'s review')
})

test('a model alias the engine does not know is refused out loud and the lane keeps its default', async () => {
  const { out, calls, labels, logs } = await run({ ...BASE_ARGS, docWriter: 'gpt-9', docJudge: '' })
  assert.ok(logs.some((l) => /ignoring docWriter:"gpt-9"/.test(l) && /stays on auto/.test(l)), logs.join('\n'))
  assert.equal(calls.find((c) => c.label === 'spec').model, 'opus')
  assert.equal(calls.find((c) => c.label === 'spec-review:r1').model, 'opus')
  assert.deepEqual(labels.filter((l) => l.startsWith('probe:')).sort(), ['probe:opus', 'probe:sonnet'])
  assert.deepEqual([out.estimate.breakdown['done:probe'].model, out.estimate.breakdown['done:probe (opus/low)'].model], ['sonnet', 'opus'])
})

test('a fallback lane is recorded and its label carries the tier', async () => {
  const { out, labels } = await run({ ...BASE_ARGS, approveEstimate: true }, { 'adversary:r0': (label) => (label.endsWith(':fb-fable') ? table()['adversary:r0'] : null) })
  assert.equal(out.ok, true)
  assert.ok(labels.includes('adversary:r0:fb-fable'))
  assert.deepEqual(out.models.fallbacks.used, [{ label: 'adversary:r0', primary: 'opus', fallback: 'fable' }])
  assert.deepEqual([out.models.spec, out.models.plan, out.models.doc_review], ['opus', 'opus', 'opus'])
  assert.equal(out.lane_errors.length, 1)
})

test('two reviewers that return nothing after their fallbacks make the run ok:false and unreviewed', async () => {
  const { out } = await run({ ...BASE_ARGS, approveEstimate: true }, { 'adversary:r0': null, 'requirements:r0': null })
  assert.equal(out.ok, false)
  assert.equal(out.review_missing, true)
  assert.equal(out.stage, 'review')
  assert.equal(out.final_review, null)
})

test('a re-review that returns nothing carries every patched finding to the orchestrator', async () => {
  const { out } = await run({ ...BASE_ARGS, approveEstimate: true }, { 'adversary:r1': null })
  assert.equal(out.ok, false)
  assert.equal(out.review_missing, true)
  assert.deepEqual(out.for_orchestrator.map((f) => f.id).sort(), ['r0:F1', 'r0:F2'])
  assert.match(out.for_orchestrator.find((f) => f.id === 'r0:F1').source, /no final review/)
})

test('a failed, disputed or re-raised patch is carried to the orchestrator; a re-raise is not counted twice', async () => {
  const findings = [
    { id: 'F1', severity: 'major', file: 'src/a.js', claim: 'one', failure_scenario: 'x' },
    { id: 'F2', severity: 'major', file: 'src/b.js', claim: 'two', failure_scenario: 'x' },
    { id: 'F3', severity: 'critical', file: 'src/c.js', claim: 'three', failure_scenario: 'x' },
  ]
  const { out, calls } = await run({ ...BASE_ARGS, approveEstimate: true }, {
    'adversary:r0': { clean: false, diff_reviewed: true, executed: true, summary: 's', findings },
    'patch:*': (label) => patched(label, { 'r0:F1': { status: 'failed', notes: 'could not' }, 'r0:F2': { status: 'disputed', notes: 'evidence here' } }),
    'adversary:r1': { clean: false, diff_reviewed: true, executed: true, summary: 's', findings: [
      { id: 'F1', severity: 'critical', file: 'src/c.js', claim: 'three, still', failure_scenario: 'x', re_raises: 'r0:F3' }] },
  })
  const rePrompt = calls.find((c) => c.label === 'adversary:r1').prompt
  assert.match(rePrompt, /"finding_id": "r0:F3"/, 'the re-review is handed the patch report to judge')
  assert.match(rePrompt, /evidence here/, 'and the dispute, with its evidence')
  const byId = Object.fromEntries(out.for_orchestrator.map((f) => [f.id, f.source]))
  assert.deepEqual(Object.keys(byId).sort(), ['r0:F1', 'r0:F2', 'r1:F1'])
  assert.match(byId['r0:F1'], /patch failed/)
  assert.match(byId['r0:F2'], /disputed/)
  assert.equal(byId['r1:F1'], 'final review')
  assert.equal(out.for_orchestrator[0].severity, 'critical')
  assert.equal(out.stopped_at_round_cap, true)
})

test('from:spec with a path: the spec is not rewritten, and every judge is told to read the document', async () => {
  const { out, calls, labels } = await run({ task: 'docs/specs/2026-09-11-x.md', from: 'spec', approveEstimate: true })
  assert.equal(out.ok, true)
  assert.ok(!labels.includes('spec') && !labels.includes('spec-review:r1'))
  assert.ok(labels.includes('plan-doc'))
  for (const l of ['recon', 'adversary:r0', 'requirements:r0']) {
    assert.match(calls.find((c) => c.label === l).prompt, /Read it whole/, l + ' is told to read the path')
  }
  assert.equal(out.documents.spec_path, 'docs/specs/2026-09-11-x.md')
})

test('from:plan: no documents, no record, straight to the slicer', async () => {
  const { out, labels } = await run({ task: 'docs/plans/2026-09-11-x.md', from: 'plan' })
  assert.equal(out.stage, 'estimate')
  assert.deepEqual(labels.filter((l) => !l.startsWith('probe:')), ['recon', 'slice'])
})

test('the token budget stops the run between phases with a report instead of a wall of nulls', async () => {
  const calls = []
  const agent = async (prompt, opts) => {
    calls.push(opts.label)
    const t = table()
    const base = opts.label.replace(/:fb-\w+$/, '')
    const hit = t[base] || t[Object.keys(t).find((k) => k.endsWith('*') && base.startsWith(k.slice(0, -1)))]
    return typeof hit === 'function' ? hit(opts.label) : hit
  }
  const parallel = (thunks) => Promise.all(thunks.map((fn) => Promise.resolve().then(fn).catch(() => null)))
  let spent = 0
  const budget = { total: 100000, spent: () => spent, remaining: () => Math.max(0, 100000 - spent) }
  const wrapped = async (p, o) => { const r = await agent(p, o); if (o.label === 'slice') spent = 90000; return r }
  const out = await engine(SLICED, wrapped, parallel, () => {}, () => {}, () => {}, budget)
  assert.equal(out.ok, false)
  assert.equal(out.stage, 'implement')
  assert.match(out.error, /budget/)
  assert.ok(!calls.some((l) => l.startsWith('impl:')))
})

test('the implementer is told to stage by name and never sweep the shared tree', async () => {
  const { calls } = await run(SLICED)
  const impl = calls.find((c) => c.label === 'impl:s1').prompt
  assert.match(impl, /git add <file>/)
  assert.match(impl, /never `git add -A`/i)
})

// ---------------------------------------------------------------------------
// The verdict is mechanical. ok:true means the run completed AND every gate
// passed; anything else names its reasons in `not_ok`.
// ---------------------------------------------------------------------------
test('a slice with no implementer result makes the run not ok, and not_ok names it', async () => {
  const { out } = await run({ ...SLICED, fallback: false }, { 'impl:s2': new Error('budget exhausted') })
  assert.equal(out.ok, false)
  assert.deepEqual(out.not_implemented, ['s2'])
  assert.ok(out.not_ok.some((r) => /not implemented/.test(r)), out.not_ok.join(' | '))
})

test('the adversary is told to run the check itself and is handed the implementers\' reports as claims', async () => {
  const { calls, out } = await run(SLICED)
  const p = calls.find((c) => c.label === 'adversary:r0').prompt
  assert.match(p, /RUN THE CHECK YOURSELF/)
  assert.match(p, /node --test/)
  assert.match(p, /WHAT THE IMPLEMENTERS CLAIM/)
  assert.match(p, /"slice": "s1"/)
  assert.match(p, /TODO stubs/, 'the old verifier hunt list travels with the adversary')
  assert.deepEqual(out.implementation.map((r) => r.slice), ['s1', 's2'])
  assert.equal(out.implementation[0].impl.slice_results[0].status, 'done')
})

test('a final review that did not run the check cannot make the run ok when the repo has checks', async () => {
  const { out } = await run({ ...BASE_ARGS, approveEstimate: true }, {
    'adversary:r1': { clean: true, diff_reviewed: true, executed: false, findings: [], summary: 'read it' },
  })
  assert.equal(out.ok, false)
  assert.equal(out.final_review.clean, false)
  assert.equal(out.final_review.claimed_clean, true)
  assert.ok(out.not_ok.some((r) => /did not run the check/.test(r)), out.not_ok.join(' | '))
})

test('a first review with no findings but executed:false is not clean, so nothing is patched and the run is not ok', async () => {
  const { out, labels } = await run({ ...BASE_ARGS, approveEstimate: true }, {
    'adversary:r0': { clean: true, diff_reviewed: true, executed: false, findings: [], summary: 'skimmed' },
  })
  assert.ok(!labels.some((l) => l.startsWith('patch:')))
  assert.equal(out.final_review.clean, false)
  assert.equal(out.ok, false)
})

test('without executable checks a review that read the diff and found nothing is clean', async () => {
  const { out, calls } = await run({ ...BASE_ARGS, approveEstimate: true }, {
    recon: { ...RECON, verify_commands: [], primary_check_cmd: '', has_executable_checks: false },
    'adversary:r0': { clean: true, diff_reviewed: true, executed: false, checks_available: false, findings: [], summary: 'read only' },
  })
  assert.equal(out.repo.executable_checks, false)
  assert.equal(out.final_review.clean, true)
  assert.equal(out.ok, true)
  assert.match(calls.find((c) => c.label === 'adversary:r0').prompt, /nothing executable/i)
})

test('a review that says clean:true but lists findings is not clean: the findings are patched and reported', async () => {
  const { out, labels } = await run({ ...BASE_ARGS, approveEstimate: true }, {
    'adversary:r0': { clean: true, diff_reviewed: true, executed: true, summary: 'clean?', findings: [
      { id: 'F1', severity: 'critical', file: 'src/a.js', claim: 'bug', failure_scenario: 'x -> crash' }] },
  })
  assert.ok(labels.includes('patch:r0:F1'), 'the critical finding was patched despite clean:true')
  assert.equal(out.patch_rounds.length, 1)
})

test('a review that did not read the diff cannot make the run ok', async () => {
  const { out } = await run({ ...BASE_ARGS, approveEstimate: true }, {
    'adversary:r1': { clean: true, diff_reviewed: false, executed: true, findings: [], summary: 'skimmed' },
  })
  assert.equal(out.ok, false)
  assert.equal(out.final_review.clean, false)
  assert.ok(out.not_ok.some((r) => /diff/.test(r)), out.not_ok.join(' | '))
})

test('the slicer\'s notes are surfaced on plan.notes and never make the run not ok', async () => {
  const notes = ['s4 depends on s3\'s module', 'make deploy is outside every slice by the task\'s own instruction']
  const { out, logs } = await run(SLICED, { slice: { shared_context: 'ctx', task_summary: 'brief', slices: SLICES, uncovered: [], notes } })
  assert.equal(out.ok, true)
  assert.deepEqual(out.plan.notes, notes)
  assert.deepEqual(out.plan.uncovered, [])
  assert.ok(logs.some((l) => /planner notes: s4 depends/.test(l)))
})

test('scope the slicer left uncovered makes the run not ok', async () => {
  const { out } = await run(SLICED, { slice: { shared_context: 'ctx', task_summary: 'brief', slices: SLICES, uncovered: ['the docs'] } })
  assert.equal(out.ok, false)
  assert.ok(out.not_ok.some((r) => /uncovered/.test(r)), out.not_ok.join(' | '))
})

test('uncommitted changes in the tree at review time make the run not ok', async () => {
  const { out } = await run({ ...BASE_ARGS, approveEstimate: true }, {
    'adversary:r0': { clean: true, diff_reviewed: true, executed: true, findings: [], summary: 'clean', dirty_paths: ' M src/a.js' },
  })
  assert.equal(out.ok, false)
  assert.equal(out.uncommitted_at_review, ' M src/a.js')
  assert.ok(out.not_ok.some((r) => /uncommitted/.test(r)), out.not_ok.join(' | '))
})

test('a clean, complete run is ok with no reasons against it', async () => {
  const { out } = await run({ ...BASE_ARGS, approveEstimate: true })
  assert.equal(out.ok, true)
  assert.deepEqual(out.not_ok, [])
})

test('the result reports wall clock for the run and agent-seconds per phase, one entry per lane', async () => {
  const { out, labels } = await run({ ...BASE_ARGS, approveEstimate: true })
  assert.ok(Number.isInteger(out.timing.run_wall_clock_seconds))
  assert.ok('Implement' in out.timing.agent_seconds_by_phase && 'Review' in out.timing.agent_seconds_by_phase)
  const timed = out.timing.lanes.map((t) => t.label)
  assert.deepEqual(timed, labels.filter((l) => !l.startsWith('probe:')), 'every lane through callAgent is timed')
})

test('a sandbox with no clock still completes the run: lane seconds are null and the phase sums stay finite', async () => {
  const saved = globalThis.performance
  Object.defineProperty(globalThis, 'performance', { value: undefined, configurable: true, writable: true })
  try {
    const { out } = await run({ ...BASE_ARGS, approveEstimate: true })
    assert.equal(out.ok, true)
    assert.equal(out.timing.run_wall_clock_seconds, null)
    assert.ok(out.timing.lanes.length > 0 && out.timing.lanes.every((t) => t.seconds === null))
    assert.ok(Object.values(out.timing.agent_seconds_by_phase).every((v) => Number.isFinite(v)))
  } finally {
    Object.defineProperty(globalThis, 'performance', { value: saved, configurable: true, writable: true })
  }
})

test('the engine never reads the wall clock or randomness: the Workflow runtime rejects the script text statically', () => {
  const src = SRC
  for (const bad of ['Date.now(', 'new Date()', 'Math.random(']) {
    assert.ok(!src.includes(bad), bad + ' must not appear in the engine')
  }
})

// ---------------------------------------------------------------------------
// The shared tree: what the prompts must say, and what runs beside what.
// ---------------------------------------------------------------------------
test('implementers and patchers commit by pathspec, so a sibling\'s staged file is never swept into their commit', async () => {
  const { calls } = await run(SLICED)
  for (const label of ['impl:s1', 'patch:r0:F1']) {
    const p = calls.find((c) => c.label === label).prompt
    assert.match(p, /git commit -m "<message>" -- <file>/, label)
    assert.match(p, /never `git add -A`/i, label)
  }
})

// Tracks, per agent label, how many implement/patch agents were live when it started.
function concurrencyTable(over) {
  const live = new Set()
  const liveAt = {}
  const t = table(over)
  const wrap = (key) => {
    const base = t[key]
    t[key] = async (label, prompt, opts) => {
      liveAt[label] = [...live]
      live.add(label)
      await new Promise((r) => setImmediate(r))
      live.delete(label)
      return typeof base === 'function' ? base(label, prompt, opts) : base
    }
  }
  wrap('impl:*'); wrap('patch:*')
  return { t, liveAt }
}

test('a slice with no declared files runs with nothing else live, after the grouped slices', async () => {
  const three = [{ id: 's0', title: 'z', prompt: 'do z', files: [], done_when: 'z' }, ...SLICES]
  const { t, liveAt } = concurrencyTable({ slice: { shared_context: 'ctx', task_summary: 'brief', slices: three, uncovered: [] } })
  const { labels } = await run(SLICED, t)
  assert.deepEqual(liveAt['impl:s0'], [], 's0 started with no other implementer live: ' + JSON.stringify(liveAt))
  assert.ok(labels.indexOf('impl:s0') > labels.indexOf('impl:s2'), 'the exclusive slice runs after the grouped ones')
  assert.ok(liveAt['impl:s2'].includes('impl:s1'), 'the disjoint slices still run beside each other')
})

test('a file touched outside the declared set that another group declared is a violation and a reason against the run', async () => {
  const { out } = await run(SLICED, {
    'impl:s1': { slice_results: [{ id: 's1', status: 'done', commit_sha: 'c1', files_touched: ['src/a.js', 'src/b.js'], checks_run: 'node --test', checks_passed: true, notes: 'had to' }] },
  })
  assert.deepEqual(out.footprint_violations, [{ slice: 's1', file: 'src/b.js', collides_with: ['s2'] }])
  assert.equal(out.ok, false)
  assert.ok(out.not_ok.some((r) => /undeclared/.test(r)), out.not_ok.join(' | '))
})

test('findings that share a file go to one patcher, and a finding with no file runs alone', async () => {
  const findings = [
    { id: 'F1', severity: 'major', file: 'src/a.js', files: ['src/a.js', 'test/shared.test.js'], claim: 'one', failure_scenario: 'x' },
    { id: 'F2', severity: 'major', file: 'src/b.js', files: ['src/b.js', 'test/shared.test.js'], claim: 'two', failure_scenario: 'x' },
    { id: 'F3', severity: 'major', claim: 'three', failure_scenario: 'x' },
    { id: 'F4', severity: 'major', file: 'src/d.js', claim: 'four', failure_scenario: 'x' },
  ]
  const { t, liveAt } = concurrencyTable({ 'adversary:r0': { clean: false, diff_reviewed: true, executed: true, summary: 's', findings } })
  const { out, labels } = await run(SLICED, t)
  assert.deepEqual(labels.filter((l) => l.startsWith('patch:')).sort(), ['patch:r0:F1+r0:F2', 'patch:r0:F3', 'patch:r0:F4'])
  assert.deepEqual(liveAt['patch:r0:F3'].filter((l) => l.startsWith('patch:')), [], 'F3 (no file) ran with no patcher live')
  assert.ok(liveAt['patch:r0:F4'].includes('patch:r0:F1+r0:F2') || liveAt['patch:r0:F1+r0:F2'].includes('patch:r0:F4'), 'the file-disjoint groups ran beside each other')
  assert.deepEqual(out.patch_rounds[0].patched.map((p) => [p.finding.id, p.patch.finding_id]).sort(),
    [['r0:F1', 'r0:F1'], ['r0:F2', 'r0:F2'], ['r0:F3', 'r0:F3'], ['r0:F4', 'r0:F4']], 'one result per finding, however they were grouped')
})

// ---------------------------------------------------------------------------
// The front half: questions are never dropped, and a lost document lane stops the run.
// ---------------------------------------------------------------------------
test('a spec writer\'s Q1 and a reviewer\'s Q1 are both asked', async () => {
  const q = (question) => ({ id: 'Q1', question, options: [{ label: 'a', consequence: 'c' }, { label: 'b', consequence: 'd' }], recommended: 'a', why: 'w' })
  const { out } = await run(BASE_ARGS, {
    spec: { ...table().spec, open_questions: [q('Delete old rows?')] },
    'spec-review:r1': { status: 'approved', findings: [], summary: 'fine', questions_for_owner: [q('Charge the card?')] },
  })
  assert.equal(out.paused, true)
  assert.deepEqual(out.questions.map((x) => x.question), ['Delete old rows?', 'Charge the card?'])
})

test('the plan writer can escalate an owner question, and the run pauses at the plan stage', async () => {
  const { out, calls } = await run(BASE_ARGS, {
    'plan-doc': { ...table()['plan-doc'], open_questions: [{ id: 'Q1', question: 'Drop the column now or in a later migration?', options: [
      { label: 'now', consequence: 'data gone' }, { label: 'later', consequence: 'kept' }], recommended: 'later', why: 'reversible' }] },
  })
  assert.equal(out.paused, true)
  assert.equal(out.stage, 'plan')
  assert.deepEqual(out.questions.map((q) => q.id), ['plan:Q1'])
  assert.match(calls.find((c) => c.label === 'plan-doc').prompt, /open_questions/)
})

test('an answers author that returns nothing stops the run: the owner\'s decision is not claimed as recorded', async () => {
  const withQ = { spec: { ...table().spec, open_questions: [{ id: 'Q1', question: 'Delete old rows?', options: [
    { label: 'yes', consequence: 'data gone' }, { label: 'no', consequence: 'kept' }], recommended: 'no', why: 'reversible' }] }, 'spec-answers': null }
  const { out, labels } = await run({ ...BASE_ARGS, answers: [{ id: 'spec:Q1', answer: 'yes' }] }, withQ)
  assert.equal(out.ok, false)
  assert.equal(out.stage, 'spec')
  assert.match(out.error, /answer/)
  assert.ok(!labels.includes('plan-doc'))
  assert.ok(!out.documents.decisions.some((d) => d.why === "the owner's answer"))
})

test('a reviewer that lists findings without committing them gets an editor, whose commit carries the fold-in', async () => {
  const { out, labels, calls } = await run(BASE_ARGS, {
    'spec-review:r1': { ...table()['spec-review:r1'], commit_sha: '', document_diff_stat: '' },
    'spec-edit:r1': { applied: ['F1'], commit_sha: 's3', document_diff_stat: ' docs/specs/2026-09-11-x.md | 4 ++--', summary: 'applied F1' },
  })
  assert.equal(out.stage, 'estimate')
  assert.ok(labels.indexOf('spec-edit:r1') > labels.indexOf('spec-review:r1'))
  const edit = calls.find((c) => c.label === 'spec-edit:r1')
  assert.equal(edit.model, 'opus')
  assert.match(edit.prompt, /reported no commit/)
  assert.match(edit.prompt, /"F1"/)
  assert.equal(out.documents.spec_reviews[0].fold.commit_sha, 's3')
  assert.equal(out.estimate.breakdown['done:doc_review'].agents, 2, 'the review and its editor')
  assert.equal(out.estimate.breakdown['done:plan_review'].agents, 1)
})

test('a `git show --stat` that elides a long path from the left still counts as a fold-in', async () => {
  // git wraps the stat's path column and prints ` ...-14-symbol-vocabularies.md | 284 +++--`
  // for a path this engine writes itself; a literal basename match fails on a real fold-in.
  const elided = await run(BASE_ARGS, {
    'spec-review:r1': { ...table()['spec-review:r1'], document_diff_stat: ' ...-09-11-x.md | 284 ++++++++---\n 1 file changed, 245 insertions(+), 39 deletions(-)' },
  })
  assert.equal(elided.out.stage, 'estimate')
  assert.ok(!elided.labels.includes('spec-edit:r1'))
  assert.equal(elided.out.documents.spec_reviews[0].fold.commit_sha, 's2')
  // a rename row keeps its target last, and an elided path for a DIFFERENT file is still no proof
  const wrong = await run(BASE_ARGS, {
    'spec-review:r1': { ...table()['spec-review:r1'], document_diff_stat: ' ...-09-11-other.md | 4 ++--' },
  })
  assert.equal(wrong.out.stage, 'spec-review')
  assert.ok(wrong.labels.includes('spec-edit:r1'))
})

test('a review that reuses the writer\'s commit or does not touch the document is no fold-in; a failed editor stops the run', async () => {
  const a = await run(BASE_ARGS, {
    'plan-review:r1': { status: 'issues_found', findings: [{ id: 'F1', severity: 'major', where: 'Task 1', claim: 'c', evidence: 'e', fix: 'f', disposition: 'folded', changed: 'x' }],
      commit_sha: 'p1', document_diff_stat: ' docs/plans/2026-09-11-x.md | 2 +-', summary: 's' },
    'plan-edit:r1': { applied: ['F1'], commit_sha: 'p2', document_diff_stat: ' src/a.js | 2 +-', summary: 'edited the wrong file' },
  })
  assert.equal(a.out.ok, false)
  assert.equal(a.out.stage, 'plan-review')
  assert.match(a.out.error, /previous commit on the document \(p1\)/)
  assert.match(a.out.error, /does not list docs\/plans\/2026-09-11-x\.md/)
  assert.ok(!a.labels.includes('slice'))
  const b = await run(BASE_ARGS, { 'spec-review:r1': { ...table()['spec-review:r1'], document_diff_stat: ' README.md | 1 +' } })
  assert.equal(b.out.stage, 'spec-review')
  assert.ok(b.labels.includes('spec-edit:r1'))
  assert.match(b.out.error, /editor sent after it returned nothing/)
  assert.ok(!b.labels.includes('plan-doc'))
})

test('a document reviewer that returns nothing stops the run before anything is sliced', async () => {
  const a = await run(BASE_ARGS, { 'spec-review:r1': null })
  assert.equal(a.out.ok, false); assert.equal(a.out.stage, 'spec-review'); assert.ok(!a.labels.includes('slice'))
  const c = await run(BASE_ARGS, { 'plan-review:r1': null })
  assert.equal(c.out.ok, false); assert.equal(c.out.stage, 'plan-review'); assert.ok(!c.labels.includes('slice'))
})

test('the plan is re-measured once, after the owner\'s answers are written into it', async () => {
  const withQ = { 'plan-doc': { ...table()['plan-doc'], open_questions: [{ id: 'Q1', question: 'Drop now?', options: [
    { label: 'now', consequence: 'gone' }, { label: 'later', consequence: 'kept' }], recommended: 'later', why: 'reversible' }] },
    'plan-answers': { folded: [], refuted: [], commit_sha: 'a2', summary: 'answers recorded' },
    'plan-index': { path: 'docs/plans/2026-09-11-x.md', title: 'x', commit_sha: 'a2', global_constraints_lines: '5-9', requirements: REQS,
      tasks: [{ ...TASKS[0], lines: '10-44' }, { ...TASKS[1], lines: '45-90' }] } }
  const { labels, out } = await run({ ...BASE_ARGS, answers: [{ id: 'plan:Q1', answer: 'later' }] }, withQ)
  assert.ok(labels.indexOf('plan-index') > labels.indexOf('plan-answers'), 'measured after the answers author: ' + labels.join(','))
  assert.equal(labels.filter((l) => l === 'plan-index').length, 1)
  assert.equal(out.documents.plan.commit_sha, 'a2')
  assert.equal(out.documents.plan.tasks[1].lines, '45-90')
  assert.equal(out.documents.plan.decisions.length, 1)
})

test('with pauseForOwner:false the writers and reviewers are told the owner will not be asked, and no lane babysits a test run', async () => {
  const { calls } = await run({ ...BASE_ARGS, pauseForOwner: false })
  for (const l of ['spec', 'plan-doc', 'spec-review:r1', 'plan-review:r1']) {
    assert.match(calls.find((c) => c.label === l).prompt, /owner not asked/, l)
  }
  const paused = await run(BASE_ARGS)
  assert.doesNotMatch(paused.calls.find((c) => c.label === 'spec').prompt, /WILL NOT BE ASKED/)
  const recon = paused.calls.find((c) => c.label === 'recon').prompt
  assert.match(recon, /RUN EXACTLY ONE/)
  assert.match(recon, /timeout 180/)
  const planReview = paused.calls.find((c) => c.label === 'plan-review:r1').prompt
  assert.match(planReview, /Do NOT run the test suite/)
  assert.match(planReview, /PART 2 — FOLD IN/)
  assert.match(planReview, /EDIT THE DOCUMENT YOURSELF/)
  assert.match(planReview, /PART 3 — PROVE IT\. Run `git show --stat <commit_sha> -- docs\/plans\/2026-09-11-x\.md`/)
})

// ---------------------------------------------------------------------------
// The check command, and the patch round's own ordering.
// ---------------------------------------------------------------------------
test('an explicit testCmd wins even when recon found nothing executable', async () => {
  const { out, calls } = await run({ ...BASE_ARGS, approveEstimate: true, testCmd: 'make check' },
    { recon: { ...RECON, verify_commands: [], primary_check_cmd: '', has_executable_checks: false } })
  assert.equal(out.repo.executable_checks, true)
  assert.equal(out.repo.check_command, 'make check')
  assert.match(calls.find((c) => c.label === 'adversary:r0').prompt, /RUN THE CHECK YOURSELF, first\. The command that proves this repo still works is: make check/)
})

test('a group with more findings than one patcher takes is split, in order, and the re-review follows the whole round', async () => {
  const findings = [1, 2, 3, 4, 5, 6].map((n) => ({ id: 'F' + n, severity: 'major', file: 'src/a.js', claim: 'c' + n, failure_scenario: 'x' }))
  const { t, liveAt } = concurrencyTable({ 'adversary:r0': { clean: false, diff_reviewed: true, executed: true, summary: 's', findings } })
  const { labels } = await run(SLICED, t)
  const patches = labels.filter((l) => l.startsWith('patch:'))
  assert.deepEqual(patches, ['patch:r0:F1+r0:F2+r0:F3+r0:F4+r0:F5', 'patch:r0:F6'])
  assert.ok(!liveAt[patches[1]].includes(patches[0]), 'the second patcher waited for the first, which was in the same file')
  assert.ok(labels.indexOf('adversary:r1') > labels.indexOf(patches[1]), 'the re-review runs after the last patcher')
  assert.ok(!labels.some((l) => l.startsWith('verify:')), 'no patch verifier lane')
})

// ---------------------------------------------------------------------------
// from:'slices' — the orchestrator hands the engine finished slices and the
// slicer lane is skipped; without slices under from:'slices' the slicer runs
// exactly as it does for from:'plan'.
// ---------------------------------------------------------------------------
test('from:\'slices\' with the orchestrator\'s slices: no documents, no slicer, straight to the implementers', async () => {
  const { out, calls, labels } = await run({
    task: 'Fix the slugify helper', from: 'slices', slices: SLICES,
    sharedContext: 'ORCH CONTEXT HERE', taskSummary: 'the brief', maxUsd: 60,
  }, { recon: { ...RECON, conventions: 'commit by pathspec', layout_notes: 'src holds the code' } })
  assert.equal(out.ok, true)
  assert.equal(out.paused, false)
  assert.ok(!labels.some((l) => ['spec', 'plan-doc', 'slice', 'spec-review:r1', 'plan-review:r1'].includes(l)), labels.join(','))
  assert.ok(labels.includes('impl:s1') && labels.includes('impl:s2') && labels.includes('adversary:r0'))
  assert.deepEqual(labels.slice(0, 3).sort(), ['probe:opus', 'probe:sonnet', 'recon'])
  assert.equal(out.plan.source, 'orchestrator')
  assert.equal(out.models.slice, 'orchestrator')
  assert.equal(out.estimate, undefined)
  assert.equal(out.cost.estimate.breakdown['done:slice'], undefined)
  assert.doesNotMatch(calls.find((c) => c.label === 'recon').prompt, /WHERE THE TASK LANDS/)
  const impl = calls.find((c) => c.label === 'impl:s1').prompt
  assert.match(impl, /ORCH CONTEXT HERE/)
  assert.match(impl, /WHAT RECON ESTABLISHED/)
  assert.match(impl, /check command: node --test/)
  assert.match(impl, /conventions \(binding\): commit by pathspec/)
  assert.match(impl, /layout: src holds the code/)
  assert.match(impl, /THE TASK IN BRIEF[\s\S]*the brief/)
  assert.deepEqual(out.plan.slices, SLICES)
  assert.equal(out.documents.from, 'slices')
  assert.equal(out.documents.spec, null)
})

test('from:\'slices\' without taskSummary hands the implementers the full task', async () => {
  const { out, calls } = await run({ task: 'Fix the slugify helper', from: 'slices', slices: SLICES, maxUsd: 60 })
  const impl = calls.find((c) => c.label === 'impl:s1').prompt
  assert.match(impl, /Fix the slugify helper/)
  assert.match(impl, /WHAT RECON ESTABLISHED/)
  assert.match(impl, /SHARED CONTEXT:\nWHAT RECON ESTABLISHED/)
  assert.equal(out.ok, true)
})

test('from:\'slices\' without slices runs the slicer, as from:\'plan\' does', async () => {
  const task = 'Fix the slugify helper'
  const s = await run({ task, from: 'slices' })
  assert.equal(s.out.stage, 'estimate')
  assert.deepEqual(s.labels.filter((l) => !l.startsWith('probe:')), ['recon', 'slice'])
  assert.equal(s.out.plan.source, 'slicer')
  assert.ok(s.out.estimate.breakdown['done:slice'])
  const p = await run({ task, from: 'plan' })
  assert.equal(
    s.calls.find((c) => c.label === 'slice').prompt,
    p.calls.find((c) => c.label === 'slice').prompt,
  )
})

test('malformed slices are refused before anything is spent', async () => {
  const dup = [
    { id: 's1', title: 'a', prompt: 'p', files: ['a.js'], done_when: 'd' },
    { id: 's1', title: 'b', prompt: 'p', files: ['b.js'], done_when: 'd' },
  ]
  await assert.rejects(run({ task: 't', from: 'slices', slices: dup }), /args\.slices — .*repeats id "s1"/)
  await assert.rejects(
    run({ task: 't', from: 'slices', slices: [{ id: 's1', title: 'a', prompt: '  ', files: [], done_when: 'd' }] }),
    /args\.slices — .*has no prompt/,
  )
  await assert.rejects(
    run({
      task: 't', from: 'slices', maxSlices: 1, slices: [
        { id: 's1', title: 'a', prompt: 'p', files: ['a.js'], done_when: 'd' },
        { id: 's2', title: 'b', prompt: 'p', files: ['b.js'], done_when: 'd' },
      ],
    }),
    /exceed maxSlices/,
  )
  const calls = []
  const agent = async (prompt, opts) => { calls.push(opts && opts.label); return { ok: true } }
  const parallel = (thunks) => Promise.all(thunks.map((fn) => Promise.resolve().then(fn).catch(() => null)))
  const budget = { total: null, spent: () => 0, remaining: () => Infinity }
  await assert.rejects(engine({ task: 't', from: 'slices', slices: dup }, agent, parallel, () => {}, () => {}, () => {}, budget))
  assert.equal(calls.length, 0)
})

test('slices passed without from:\'slices\' are ignored out loud', async () => {
  const { out, labels, logs } = await run({ ...BASE_ARGS, slices: SLICES })
  assert.ok(logs.some((l) => /ignoring args\.slices/.test(l)), logs.join('\n'))
  assert.ok(labels.includes('spec'))
  assert.equal(out.plan.source, 'plan')
})

test('the cost gate for from:\'slices\': under the ceiling it proceeds, over it pauses, and 0 always pauses', async () => {
  const args = (extra) => ({ task: 'Fix the slugify helper', from: 'slices', slices: SLICES, ...extra })
  const under = await run(args({ maxUsd: 60 }))
  assert.equal(under.out.paused, false)
  const over = await run(args({ maxUsd: 1 }))
  assert.equal(over.out.paused, true)
  assert.equal(over.out.stage, 'estimate')
  assert.ok(Number.isFinite(over.out.estimate.total_expected_usd))
  assert.equal(over.out.estimate.breakdown['done:slice'], undefined)
  const zero = await run(args({ maxUsd: 0 }))
  assert.equal(zero.out.paused, true)
})

test('recon gates still apply under from:\'slices\', and the mode reached recon as itself', async () => {
  const { out, labels, calls } = await run(
    { task: 'Fix the slugify helper', from: 'slices', slices: SLICES, maxUsd: 60 },
    { recon: { ...RECON, dirty: true, dirty_summary: ' M a.js' } },
  )
  assert.equal(out.stage, 'recon')
  assert.match(out.error, /dirty/)
  assert.ok(!labels.some((l) => l.startsWith('impl:')))
  // An engine that did not know the mode would fall back to 'idea' and interview the repo.
  assert.doesNotMatch(calls.find((c) => c.label === 'recon').prompt, /WHERE THE TASK LANDS/)
  const trunk = await run({ task: 'Fix the slugify helper', from: 'slices', slices: SLICES, maxUsd: 60 }, { recon: { ...RECON, is_trunk: true, branch: 'main' } })
  assert.equal(trunk.out.stage, 'recon')
  assert.match(trunk.out.error, /trunk/)
})

test('sharedContext and taskSummary are honoured on the slicer path too, ahead of the slicer\'s own', async () => {
  const { calls } = await run({ task: 'Fix the slugify helper', from: 'slices', sharedContext: 'ORCH SHARED', taskSummary: 'ORCH BRIEF', maxUsd: 60 })
  const impl = calls.find((c) => c.label === 'impl:s1').prompt
  assert.match(impl, /SHARED CONTEXT:\nORCH SHARED\n\nctx\n/, 'the orchestrator\'s context first, the slicer\'s after it')
  assert.match(impl, /THE TASK IN BRIEF[^\n]*\nORCH BRIEF\n/, 'the orchestrator\'s brief wins over the slicer\'s task_summary')
  assert.doesNotMatch(impl, /WHAT RECON ESTABLISHED/, 'the slicer carries recon\'s notes itself')
  const patch = calls.find((c) => c.label === 'patch:r0:F1').prompt
  assert.match(patch, /ORCH BRIEF/)
  assert.doesNotMatch(patch, /ORCH SHARED/, 'patchers get the brief only, as in every mode')
  const { logs } = await run({ ...BASE_ARGS, sharedContext: 'x' })
  assert.ok(logs.some((l) => /ignoring args\.sharedContext/.test(l)), logs.join('\n'))
})

// ---------------------------------------------------------------------------
// v2.0.0: the worker type, who writes the code, the ledger, the two first reviews,
// grouped patches, and documents that stay out of git.
// ---------------------------------------------------------------------------
const APPROVED = { ...BASE_ARGS, approveEstimate: true }
const modelIn = (calls, label) => calls.find((c) => c.label === label).model
const promptIn = (calls, label) => calls.find((c) => c.label === label).prompt

test('every lane, the probes included, runs as the worker type; agentType:\'\' and false go back to the default agent', async () => {
  const a = await run(APPROVED)
  assert.deepEqual([...new Set(a.calls.map((c) => c.opts.agentType))], ['verified-build-worker'])
  assert.equal(a.out.models.agent_type, 'verified-build-worker')
  for (const agentType of ['', false]) {
    const b = await run({ ...APPROVED, agentType })
    assert.ok(b.calls.every((c) => !('agentType' in c.opts)))
    assert.equal(b.out.models.agent_type, null)
  }
})

test('a worker type that is not installed stops the run at the probe, and the error says what to do about it', async () => {
  const gone = { 'probe:sonnet': new Error('unknown agent type'), 'probe:opus': new Error('unknown agent type') }
  const a = await run(BASE_ARGS, gone)
  assert.equal(a.out.stage, 'probe')
  assert.match(a.out.error, /verified-build-worker/)
  assert.match(a.out.error, /install\.sh/)
  assert.match(a.out.error, /agentType:''/)
  const b = await run({ ...BASE_ARGS, agentType: '' }, gone)
  assert.doesNotMatch(b.out.error, /install\.sh/)
})

test('risk routes the implementers: routine to sonnet, hard and unlabelled to opus; patches go to opus', async () => {
  const a = await run(APPROVED)
  assert.deepEqual(a.out.models.implement_by_slice, { t1: 'opus', t2: 'sonnet' })
  assert.deepEqual([modelIn(a.calls, 'impl:t1'), modelIn(a.calls, 'impl:t2'), modelIn(a.calls, 'patch:r0:F1')], ['opus', 'sonnet', 'opus'])
  assert.deepEqual(a.out.cost.estimate.slices_by_level, { routine: 1, hard: 1 })
  const b = await run({ task: 'x', from: 'slices', slices: [SLICES[0], { ...SLICES[1], risk: 'routine' }], maxUsd: 60 })
  assert.deepEqual(b.out.models.implement_by_slice, { s1: 'opus', s2: 'sonnet' })
  await assert.rejects(run({ task: 'x', from: 'slices', slices: [{ ...SLICES[0], risk: 'easy' }] }), /risk "easy"/)
})

test('coder pins every implementer and patcher, and its price follows', async () => {
  const { out, calls } = await run({ ...APPROVED, coder: 'sonnet' })
  assert.deepEqual([modelIn(calls, 'impl:t1'), modelIn(calls, 'impl:t2'), modelIn(calls, 'patch:r0:F1')], ['sonnet', 'sonnet', 'sonnet'])
  assert.equal(out.cost.estimate.breakdown['ahead:implement_hard'].model, 'sonnet')
  const auto = await run(APPROVED)
  assert.ok(out.cost.estimate.ahead_usd < auto.out.cost.estimate.ahead_usd)
})

test('codeJudge moves every review of the diff and nothing else, and the model is probed first', async () => {
  const { out, calls, labels } = await run({ ...APPROVED, codeJudge: 'fable' }, { 'probe:fable': { ok: true } })
  for (const l of ['adversary:r0', 'requirements:r0', 'adversary:r1']) assert.equal(modelIn(calls, l), 'fable', l)
  assert.equal(modelIn(calls, 'spec-review:r1'), 'opus')
  assert.ok(labels.includes('probe:fable'))
  assert.equal(out.models.review, 'fable')
})

test('the first review is two agents: one traces the ledger, the other hunts defects and runs the check', async () => {
  const { calls, out } = await run(APPROVED)
  const trace = promptIn(calls, 'requirements:r0')
  const hunt = promptIn(calls, 'adversary:r0')
  assert.match(trace, /R1 \(sec 2\): slugs are lower case/)
  assert.match(trace, /DO NOT RUN THE CHECK COMMAND/)
  assert.match(hunt, /RUN THE CHECK YOURSELF/)
  assert.doesNotMatch(hunt, /TRACE EVERY REQUIREMENT/)
  assert.doesNotMatch(promptIn(calls, 'adversary:r1'), /TRACE EVERY REQUIREMENT/, 'the re-review does not pay for the trace again')
  assert.equal(out.first_review.coverage.length, 2)
  assert.equal(out.first_review.executed, true)
})

test('a requirement the trace marks missing becomes a finding and is patched, even when no finding was written for it', async () => {
  const { out, calls } = await run(APPROVED, { 'requirements:r0': { clean: true, diff_reviewed: true, executed: false, findings: [], summary: 'one gap', coverage: [
    { id: 'R1', requirement: 'slugs are lower case', status: 'met', evidence: 'src/a.js:3' },
    { id: 'R2', requirement: 'the README names it', status: 'missing', evidence: 'README.md never mentions it' }] } })
  const f = out.first_review.findings.find((x) => x.id === 'r0:Q-req-R2')
  assert.equal(f.severity, 'major')
  assert.ok(calls.some((c) => c.label === 'patch:r0:Q-req-R2'))
  assert.equal(out.metrics.requirement_gaps, 1)
})

test('losing one half of the first review is not a clean run, unless a full re-review followed', async () => {
  const cleanHunt = { clean: true, diff_reviewed: true, executed: true, commands_run: 'node --test', output_tail: 'ok', findings: [], summary: 'clean' }
  const a = await run(APPROVED, { 'requirements:r0': null, 'adversary:r0': cleanHunt })
  assert.equal(a.out.ok, false)
  assert.ok(a.out.not_ok.some((r) => /half of the first review is missing \(the requirement trace\)/.test(r)), a.out.not_ok.join(' | '))
  const b = await run(APPROVED, { 'requirements:r0': null })
  assert.match(promptIn(b.calls, 'adversary:r1'), /TRACE EVERY REQUIREMENT/, 'the re-review makes up for the lost trace')
  assert.equal(b.out.ok, true, b.out.not_ok.join(' | '))
  const c = await run(APPROVED, { 'adversary:r0': null })
  assert.equal(c.out.ok, false, 'nobody ran the check')
})

test('reviewLenses:1 is one agent doing both, and that is the default when the orchestrator wrote the slices', async () => {
  const a = await run({ ...APPROVED, reviewLenses: 1 })
  assert.ok(!a.labels.includes('requirements:r0'))
  assert.match(promptIn(a.calls, 'adversary:r0'), /TRACE EVERY REQUIREMENT[\s\S]*HUNT SPECIFICALLY FOR/)
  const own = { task: 'x', from: 'slices', slices: SLICES, maxUsd: 60 }
  const b = await run(own)
  assert.ok(!b.labels.includes('requirements:r0'))
  assert.match(promptIn(b.calls, 'adversary:r0'), /There is no ledger/)
  const c = await run({ ...own, reviewLenses: 2 })
  assert.ok(c.labels.includes('requirements:r0'))
})

test('the plan is a contract by default and a plan with code on request; writer and reviewer are told the same', async () => {
  const a = await run(BASE_ARGS)
  assert.match(promptIn(a.calls, 'plan-doc'), /## Requirements/)
  assert.doesNotMatch(promptIn(a.calls, 'plan-doc'), /implementation as real code/)
  assert.match(promptIn(a.calls, 'plan-review:r1'), /The plan is a CONTRACT/)
  const b = await run({ ...BASE_ARGS, planStyle: 'code' })
  assert.match(promptIn(b.calls, 'plan-doc'), /implementation as real code/)
  assert.match(promptIn(b.calls, 'plan-review:r1'), /every fenced code block/)
  assert.ok(b.out.estimate.breakdown['done:plan_doc'].usd > a.out.estimate.breakdown['done:plan_doc'].usd)
})

test('an implementer gets a pointer to its task and the brief, never the plan itself', async () => {
  const { calls, out } = await run(APPROVED)
  const p = promptIn(calls, 'impl:t1')
  assert.match(p, /Build Task 1 of the plan `docs\/plans\/2026-09-11-x\.md`/)
  assert.match(p, /lines 10-40/)
  assert.match(p, /It delivers R1/)
  assert.match(p, /THE PLAN SECTION IS A CONTRACT/)
  assert.match(p, /WHAT RECON ESTABLISHED/)
  assert.equal(out.plan.source, 'plan')
  assert.equal(out.cost.estimate.breakdown['done:slice'], undefined)
})

test('a requirement no task covers goes to the plan reviewer, and still open at the end it makes the run not ok', async () => {
  const gap = { 'plan-doc': { ...table()['plan-doc'], requirements: [...REQS, { id: 'R3', text: 'errors name the input', where: 'sec 4' },
    { id: 'R4', text: 'deploy it', where: 'sec 5', not_built_because: 'the owner deploys' }] } }
  const { out, calls } = await run(APPROVED, gap)
  const p = promptIn(calls, 'plan-review:r1')
  assert.match(p, /CHECKED BY THE ENGINE[\s\S]*R3 \(sec 4\): errors name the input/)
  assert.match(p, /LEFT OUTSIDE THE BUILD[\s\S]*the owner deploys/)
  assert.deepEqual(out.plan.uncovered, ['R3 (sec 4): errors name the input'])
  assert.match(out.plan.notes[0], /R4 — deploy it/)
  assert.equal(out.ok, false)
  assert.ok(out.not_ok.some((r) => /uncovered: R3/.test(r)), out.not_ok.join(' | '))
})

test('a plan with more tasks than maxSlices goes to the slicer, which can merge them', async () => {
  const { out, labels, logs } = await run({ ...APPROVED, maxSlices: 1 }, { slice: { shared_context: 'ctx', task_summary: 'brief', slices: [SLICES[0]], uncovered: [] } })
  assert.ok(labels.includes('slice'))
  assert.equal(out.plan.source, 'slicer')
  assert.ok(logs.some((l) => /exceed maxSlices/.test(l)), logs.join('\n'))
})

test('trackDocs:false keeps both documents out of git, and a fold-in proves itself by the file\'s sha256', async () => {
  const doc = { spec: { ...table().spec, path: '.verified-build/specs/2026-09-11-x.md', commit_sha: 'aaa111' },
    'spec-review:r1': { ...table()['spec-review:r1'], commit_sha: 'bbb222', document_diff_stat: '' },
    'plan-doc': { ...table()['plan-doc'], path: '.verified-build/plans/2026-09-11-x.md' } }
  const a = await run({ ...BASE_ARGS, trackDocs: false }, doc)
  assert.equal(a.out.stage, 'estimate')
  assert.equal(a.out.documents.tracked, false)
  for (const l of ['spec', 'plan-doc', 'spec-review:r1']) assert.match(promptIn(a.calls, l), /DO NOT COMMIT THE DOCUMENT/, l)
  assert.match(promptIn(a.calls, 'spec'), /\.verified-build\/specs/)
  assert.ok(!a.labels.includes('spec-edit:r1'), 'a changed sha256 is proof enough')
  const b = await run({ ...BASE_ARGS, trackDocs: false }, { ...doc, 'spec-review:r1': { ...table()['spec-review:r1'], commit_sha: 'aaa111', document_diff_stat: '' } })
  assert.equal(b.out.stage, 'spec-review')
  assert.match(b.out.error, /the file did not change/)
})

test('recon decides where the documents live, and an explicit trackDocs wins over it', async () => {
  const pub = { recon: { ...RECON, docs_untracked: true, docs_untracked_why: 'test/hygiene.test.js:4 refuses docs/plans' } }
  const a = await run(BASE_ARGS, pub)
  assert.equal(a.out.documents.tracked, false)
  assert.ok(a.logs.some((l) => /test\/hygiene\.test\.js:4/.test(l)), a.logs.join('\n'))
  assert.match(promptIn(a.calls, 'plan-doc'), /\.verified-build\/plans/)
  const b = await run({ ...BASE_ARGS, trackDocs: true }, pub)
  assert.equal(b.out.documents.tracked, true)
  assert.match(promptIn(b.calls, 'spec'), /docs\/specs/)
  assert.match(promptIn(a.calls, 'recon'), /docs_untracked/)
})

test('a patcher that answers with the short finding id is still credited with the fix', async () => {
  const { out } = await run(APPROVED, { 'patch:*': (label) => ({ results: patched(label).results.map((r) => ({ ...r, finding_id: r.finding_id.replace(/^r0:/, '') })) }) })
  assert.equal(out.patch_rounds[0].patched[0].patch.status, 'fixed')
  assert.equal(out.ok, true, out.not_ok.join(' | '))
})

test('nothing asks for review ids in commit messages: implementers and patchers are told to leave them out', async () => {
  const { calls } = await run(APPROVED)
  for (const l of ['impl:t1', 'patch:r0:F1']) assert.match(promptIn(calls, l), /no finding ids/, l)
  assert.doesNotMatch(promptIn(calls, 'patch:r0:F1'), /git commit -m "[^"]*(r0:F1|finding id)/)
})

test('the result carries the figures to compare the next run with', async () => {
  const { out } = await run(APPROVED)
  assert.deepEqual(out.metrics, { slices: 2, by_level: { levels: { hard: { slices: 1, blocking: 1, handed_back: 0 }, routine: { slices: 1, blocking: 0, handed_back: 0 } }, blocking_without_a_slice: 0 },
    first_review_blocking: 1, first_review_blocking_per_slice: 0.5,
    requirement_gaps: 0, after_patch_blocking: 0, after_patch_re_raised: 0, after_patch_new: 0 })
})

// ----- Auto-decide ---------------------------------------------------------
const setIn = (calls, label) => { const c = calls.find((x) => x.label === label); return c && c.opts.model + '/' + c.opts.effort }
const HIGH = { recon: { ...RECON, stakes: 'high', stakes_why: 'the migration rewrites stored invoices' }, 'probe:fable': { ok: true } }

test('with ordinary stakes and levels the lanes run where the table puts them, and nobody probes fable', async () => {
  const { out, calls, labels } = await run(APPROVED, { recon: { ...RECON, stakes: 'normal', stakes_why: 'a visible bug' } })
  assert.deepEqual(['recon', 'spec', 'spec-review:r1', 'plan-doc', 'plan-review:r1', 'impl:t1', 'impl:t2', 'requirements:r0', 'adversary:r0', 'patch:r0:F1', 'adversary:r1'].map((l) => setIn(calls, l)),
    ['sonnet/high', 'opus/high', 'opus/high', 'opus/high', 'opus/high', 'opus/high', 'sonnet/medium', 'opus/high', 'opus/high', 'opus/high', 'opus/high'])
  assert.ok(!labels.includes('probe:fable'))
  assert.deepEqual([out.auto.on, out.auto.stakes.level, out.auto.stakes.by, out.auto.stakes.why], [true, 'normal', 'recon', 'a visible bug'])
  assert.deepEqual(out.auto.pinned, {})
  assert.ok(out.auto.lanes.includes('impl:t2: sonnet/medium'))
  assert.equal(out.ok, true, out.not_ok.join(' | '))
})

test('high stakes put fable on the document reviews and the defect hunt, after one probe, and opus writes at xhigh', async () => {
  const { out, calls, labels } = await run(APPROVED, HIGH)
  assert.deepEqual(['spec', 'spec-review:r1', 'plan-doc', 'plan-review:r1', 'requirements:r0', 'adversary:r0', 'adversary:r1', 'impl:t1', 'impl:t2'].map((l) => setIn(calls, l)),
    ['opus/xhigh', 'fable/high', 'opus/xhigh', 'fable/high', 'opus/high', 'fable/high', 'fable/high', 'opus/high', 'sonnet/medium'])
  assert.equal(labels.filter((l) => l === 'probe:fable').length, 1)
  assert.ok(labels.indexOf('probe:fable') > labels.indexOf('spec') && labels.indexOf('probe:fable') < labels.indexOf('spec-review:r1'))
  assert.deepEqual(out.models.probed, ['sonnet', 'opus', 'fable'])
  assert.equal(out.cost.estimate.breakdown['done:doc_review'].model, 'fable')
  assert.equal(out.cost.estimate.breakdown['ahead:review (fable/high)'].agents, 2)
})

test('an agent that reads more can raise the stakes for everything after it, and cannot lower them', async () => {
  const up = { ...table().spec, stakes: 'high', stakes_why: 'deletes the old rows' }
  const a = await run(APPROVED, { recon: { ...RECON, stakes: 'low', stakes_why: 'internal' }, spec: up, 'probe:fable': { ok: true },
    'spec-review:r1': { ...table()['spec-review:r1'], stakes: 'low', stakes_why: 'fine' } })
  assert.deepEqual(['spec', 'spec-review:r1', 'plan-doc', 'adversary:r0'].map((l) => setIn(a.calls, l)), ['opus/medium', 'fable/high', 'opus/xhigh', 'fable/high'])
  assert.deepEqual(a.out.auto.stakes.raised, [{ from: 'low', to: 'high', by: 'the spec writer', why: 'deletes the old rows' }])
  const b = await run(APPROVED, { 'plan-review:r1': { ...table()['plan-review:r1'], stakes: 'high', stakes_why: 'x' }, 'probe:fable': { ok: true } })
  assert.deepEqual(['plan-review:r1', 'adversary:r0'].map((l) => setIn(b.calls, l)), ['opus/high', 'fable/high'])
  assert.ok(b.labels.indexOf('probe:fable') < b.labels.findIndex((l) => l.startsWith('impl:')), 'probed before anything is built')
  const c = await run(APPROVED, { 'plan-doc': { ...table()['plan-doc'], stakes: 'high', stakes_why: 'x' }, 'probe:fable': { ok: true } })
  assert.deepEqual(['plan-doc', 'plan-review:r1'].map((l) => setIn(c.calls, l)), ['opus/high', 'fable/high'])
  assert.equal(c.out.auto.stakes.by, 'the plan writer')
})

test('an account without fable is told so before the lane that wants it, and maxModel goes on from there', async () => {
  const none = { ...HIGH, 'probe:fable': new Error('model not enabled') }
  const { out, labels, calls } = await run(APPROVED, none)
  assert.deepEqual([out.ok, out.stage], [false, 'probe'])
  assert.match(out.error, /maxModel:'opus'/)
  assert.match(out.error, /rewrites stored invoices/)
  assert.match(out.error, /model not enabled/)
  assert.equal(labels[labels.length - 1], 'probe:fable')
  const again = await run({ ...APPROVED, maxModel: 'opus' }, none)
  assert.equal(again.out.ok, true, again.out.not_ok && again.out.not_ok.join(' | '))
  assert.deepEqual(['spec-review:r1', 'plan-review:r1', 'adversary:r0'].map((l) => setIn(again.calls, l)), ['opus/xhigh', 'opus/xhigh', 'opus/xhigh'])
  assert.ok(!again.labels.includes('probe:fable'))
  const before = calls.slice(0, -1)
  assert.deepEqual(again.calls.slice(0, before.length).map((c) => [c.prompt, c.opts]), before.map((c) => [c.prompt, c.opts]), 'the relaunch replays everything up to the probe')
  assert.deepEqual(again.out.auto.pinned, { maxModel: 'opus' })
})

test('the caller\'s stakes are final, whatever the agents say', async () => {
  const down = await run({ ...APPROVED, stakes: 'normal' }, HIGH)
  assert.equal(setIn(down.calls, 'spec-review:r1'), 'opus/high')
  assert.ok(down.logs.some((l) => /stakes stay normal/.test(l)))
  const up = await run({ ...APPROVED, stakes: 'high' }, { 'probe:fable': { ok: true } })
  assert.equal(setIn(up.calls, 'spec-review:r1'), 'fable/high')
  const typo = await run({ ...APPROVED, stakes: 'huge', maxModel: 'gpt', effort: 'hihg' })
  for (const re of [/ignoring stakes:"huge"/, /ignoring maxModel:"gpt"/, /ignoring effort:"hihg"/]) assert.ok(typo.logs.some((l) => re.test(l)), String(re))
})

test('auto:false is the fixed routing: ratings change nothing and nobody hands a slice back', async () => {
  const { out, calls, labels } = await run({ ...APPROVED, auto: false }, { ...HIGH,
    'impl:t1': { slice_results: [{ id: 't1', status: 'partial', blocked_by: 'too_hard', files_touched: [], notes: '' }] } })
  const lanes = calls.filter((c) => !c.label.startsWith('probe:')).map((c) => c.opts.effort)
  assert.deepEqual([...new Set(lanes)], ['high'])
  assert.deepEqual(['impl:t1', 'impl:t2', 'spec-review:r1', 'adversary:r0'].map((l) => setIn(calls, l)), ['opus/high', 'sonnet/high', 'opus/high', 'opus/high'])
  assert.ok(!labels.includes('impl:t1:up') && !labels.includes('probe:fable'))
  assert.doesNotMatch(promptIn(calls, 'impl:t1'), /HARDER THAN ITS LEVEL/)
  assert.equal(out.auto.on, false)
  assert.equal(out.models.effort, 'high')
})

test('an effort pin holds for every lane, and with a model pin leaves nothing to hand a slice to', async () => {
  const { calls } = await run({ ...APPROVED, effort: 'xhigh', coder: 'opus' }, HIGH)
  assert.deepEqual([...new Set(calls.filter((c) => !c.label.startsWith('probe:')).map((c) => c.opts.effort))], ['xhigh'])
  assert.doesNotMatch(promptIn(calls, 'impl:t2'), /HARDER THAN ITS LEVEL/)
})

test('a serious finding in the plan review raises the tasks it names, on the plan as it reads afterwards', async () => {
  const finding = (id, tasks) => ({ id, severity: 'major', where: 'Task 2', tasks, claim: id, evidence: 'e', fix: 'f', disposition: 'folded', changed: 'c' })
  const { out, calls, logs } = await run(APPROVED, {
    'plan-review:r1': { status: 'issues_found', findings: [finding('F1', [2]), finding('F2', [2]), finding('F3', [2])], commit_sha: 'p2', document_diff_stat: ' docs/plans/2026-09-11-x.md | 6 +-', summary: 's' },
    'plan-index': { path: 'docs/plans/2026-09-11-x.md', title: 'x', commit_sha: 'p2', requirements: REQS, tasks: [{ ...TASKS[0], risk: 'critical', risk_why: 'two writers' }, TASKS[1]] },
  })
  assert.deepEqual(out.plan.slices.map((s) => [s.id, s.rated, s.risk]), [['t1', 'hard', 'critical'], ['t2', 'routine', 'hard']])
  assert.deepEqual(['impl:t1', 'impl:t2', 'adversary:r0', 'patch:r0:F1'].map((l) => setIn(calls, l)), ['opus/xhigh', 'opus/high', 'opus/xhigh', 'opus/xhigh'])
  assert.deepEqual(out.auto.slices.map((s) => [s.level, s.rated, s.raised_because]), [['critical', 'hard', 'the plan reviewer raised it'], ['hard', 'routine', 'the plan review found 3 serious problem(s) in this task']])
  assert.ok(logs.some((l) => /t2: raised from routine to hard/.test(l)))
  assert.match(promptIn(calls, 'adversary:r0'), /START HERE[\s\S]*- t1 \(src\/a\.js\) — critical: two writers; the plan reviewer raised it[\s\S]*4 in 10/)
})

test('a slice handed back as too hard goes once to a stronger agent, which gets the first report', async () => {
  const report = (label) => ({ slice_results: [{ id: 't1', status: 'partial', blocked_by: 'too_hard', handover: 'the lock order is cyclic', commit_sha: 'c0', files_touched: label === 'impl:t1' ? ['src/b.js'] : [], notes: '' }] })
  const { out, calls, labels } = await run(APPROVED, { 'impl:t1': report, 'impl:t1:up': report })
  assert.match(promptIn(calls, 'impl:t1'), /HARDER THAN ITS LEVEL/)
  assert.equal(setIn(calls, 'impl:t1:up'), 'opus/xhigh')
  assert.match(promptIn(calls, 'impl:t1:up'), /ALREADY TRIED THIS SLICE[\s\S]*the lock order is cyclic/)
  assert.doesNotMatch(promptIn(calls, 'impl:t1:up'), /HARDER THAN ITS LEVEL/, 'there is no third agent')
  assert.equal(labels.filter((l) => l.startsWith('impl:t1')).length, 2)
  assert.deepEqual(out.auto.slices[0].handed_back, { slice: 't1', from: 'hard', to: 'critical', model: 'opus', effort: 'xhigh', why: 'the lock order is cyclic' })
  assert.equal(out.metrics.by_level.levels.hard.handed_back, 1)
  assert.ok(out.implementation.find((r) => r.slice === 't1').handed_back_by_first_agent)
  assert.equal(out.footprint_violations.length, 1, 'what the FIRST agent touched outside its files still counts')
  assert.match(promptIn(calls, 'adversary:r0'), /its first agent handed it back as too hard; reported partial \(too_hard\)/)
})

test('a critical slice handed back goes to fable; a slice that waits for a decision goes nowhere; a lost second agent keeps the first report', async () => {
  const back = (blocked_by) => (label) => ({ slice_results: [{ id: label.split(':')[1], status: 'failed', blocked_by, files_touched: [], notes: 'n' }] })
  const crit = { 'plan-doc': { ...table()['plan-doc'], tasks: [{ ...TASKS[0], risk: 'critical' }, TASKS[1]] } }
  const a = await run(APPROVED, { ...crit, 'impl:t1': back('too_hard'), 'impl:t1:up': null, 'impl:t2': back('needs_decision') })
  assert.equal(setIn(a.calls, 'impl:t1:up'), 'fable/high')
  assert.ok(!a.labels.includes('impl:t2:up'))
  assert.equal(a.out.implementation[0].impl.slice_results[0].status, 'failed')
  assert.deepEqual(a.out.not_implemented, [])
  const b = await run({ ...APPROVED, maxModel: 'opus' }, { ...crit, 'impl:t1': back('too_hard') })
  assert.ok(!b.labels.includes('impl:t1:up'), 'nothing stronger than opus/xhigh is allowed, so nothing is sent')
})

test('with the orchestrator\'s slices a critical one or high stakes bring the second reviewer', async () => {
  const args = { task: 'x', from: 'slices', maxUsd: 90 }
  const plain = await run({ ...args, slices: SLICES })
  assert.ok(!plain.labels.includes('requirements:r0'))
  const crit = await run({ ...args, slices: [{ ...SLICES[0], risk: 'critical', risk_why: 'auth' }, SLICES[1]] })
  assert.equal(setIn(crit.calls, 'requirements:r0'), 'opus/high')
  assert.equal(setIn(crit.calls, 'adversary:r0'), 'opus/xhigh')
  assert.equal(crit.out.auto.slices[0].why, 'auth')
  const pinned = await run({ ...args, slices: [{ ...SLICES[0], risk: 'critical' }], reviewLenses: 1 })
  assert.ok(!pinned.labels.includes('requirements:r0'))
})

test('the gate shows what was decided and what it costs, and approving it replays every call before it', async () => {
  const gate = await run(BASE_ARGS, HIGH)
  assert.equal(gate.out.stage, 'estimate')
  assert.deepEqual(gate.out.auto.slices.map((s) => [s.id, s.level, s.model, s.effort]), [['t1', 'hard', 'opus', 'high'], ['t2', 'routine', 'sonnet', 'medium']])
  assert.equal(gate.out.auto.stakes.level, 'high')
  assert.equal(gate.out.estimate.breakdown['ahead:implement_routine'].effort, 'medium')
  const go = await run(APPROVED, HIGH)
  assert.deepEqual(go.calls.slice(0, gate.calls.length).map((c) => [c.prompt, c.opts]), gate.calls.map((c) => [c.prompt, c.opts]))
  const pinnedLate = await run({ ...APPROVED, coder: 'opus' }, HIGH)
  assert.deepEqual(pinnedLate.calls.slice(0, gate.calls.length).map((c) => [c.prompt, c.opts]), gate.calls.map((c) => [c.prompt, c.opts]), 'a coder pinned at the gate replays the documents')
  const plainGate = await run(BASE_ARGS)
  for (const pin of [{ codeJudge: 'fable' }, { coder: 'fable' }, { reviewLenses: 1 }]) {
    const late = await run({ ...APPROVED, ...pin }, { 'probe:fable': { ok: true } })
    assert.deepEqual(late.calls.slice(0, plainGate.calls.length).map((c) => [c.prompt, c.opts]), plainGate.calls.map((c) => [c.prompt, c.opts]), JSON.stringify(pin))
    assert.equal(late.labels.filter((l) => l === 'probe:fable').length, pin.reviewLenses ? 0 : 1, 'a model pinned for the code is still probed before the build')
  }
  const no = await run({ ...APPROVED, coder: 'fable' }, { 'probe:fable': null })
  assert.equal(no.out.stage, 'probe')
  assert.match(no.out.error, /the caller named fable for the implementers/)
  assert.ok(!no.labels.some((l) => l.startsWith('impl:')))
})

test('the profile row is the engine\'s own and never reaches agent()', async () => {
  const { calls } = await run(APPROVED, HIGH)
  for (const c of calls) assert.ok(!('row' in c.opts), c.label)
})

// ----- Auto-decide: what an independent review of it found (2026-12-22) ------
const planWith = (tasks, over) => ({ ...table()['plan-doc'], tasks, ...(over || {}) })
const planFinding = (over) => ({ id: 'F1', severity: 'major', where: 'Task 1', tasks: [1], claim: 'c', evidence: 'e', fix: 'f', disposition: 'folded', changed: 'ch', ...over })
const planReview = (findings, over) => ({ status: 'issues_found', findings, commit_sha: 'p2', document_diff_stat: ' docs/plans/2026-09-11-x.md | 6 +-', summary: 's', ...(over || {}) })
const replays = (again, before, n) => assert.deepEqual(again.calls.slice(0, n).map((c) => [c.prompt, c.opts]), before.calls.slice(0, n).map((c) => [c.prompt, c.opts]))

test('a level the plan reviewer raised counts even when it reports no finding, because the plan is read again', async () => {
  const { out, calls, labels } = await run(APPROVED, {
    'plan-review:r1': { status: 'approved', findings: [], commit_sha: 'p2', summary: 'raised task 2' },
    'plan-index': planWith([TASKS[0], { ...TASKS[1], risk: 'critical', risk_why: 'two writers' }], { commit_sha: 'p2' }) })
  assert.ok(labels.includes('plan-index'))
  assert.equal(setIn(calls, 'impl:t2'), 'opus/xhigh')
  assert.equal(out.auto.slices[1].raised_because, 'the plan reviewer raised it')
  assert.match(promptIn(calls, 'plan-review:r1'), /A level you raise is a finding of its own, `minor`/)
  const same = await run(APPROVED, { 'plan-review:r1': { status: 'approved', findings: [], commit_sha: 'p1', summary: 'nothing' } })
  assert.ok(!same.labels.includes('plan-index'), 'the writer\'s own commit is no new edit')
})

test('levels follow a task that the plan review renumbered', async () => {
  const { out, calls } = await run(APPROVED, {
    'plan-doc': planWith([{ ...TASKS[0], title: 'parser', risk: 'critical' }, { ...TASKS[1], title: 'readme' }]),
    'plan-review:r1': planReview([planFinding({ severity: 'minor', tasks: [1] })]),
    'plan-index': planWith([{ ...TASKS[1], n: 1, title: 'config', files: ['src/c.js'] }, { ...TASKS[0], n: 2, title: 'parser', risk: 'critical' }, { ...TASKS[1], n: 3, title: 'readme' }]) })
  assert.deepEqual(out.auto.slices.map((x) => [x.title, x.level, x.raised_because]), [['config', 'routine', undefined], ['parser', 'critical', undefined], ['readme', 'routine', undefined]])
  assert.match(promptIn(calls, 'plan-review:r1'), /Never renumber a task/)
})

test('fable is probed before the round that wants it, and the relaunch replays everything up to there', async () => {
  const raise = { ...table()['spec-review:r1'], stakes: 'high', stakes_why: 'drops a table' }
  const over = { 'spec-review:r1': raise, 'spec-review:r2': { status: 'approved', findings: [], commit_sha: '', summary: 'fine' }, 'probe:fable': null }
  const a = await run({ ...APPROVED, docRounds: 2 }, over)
  assert.deepEqual([a.out.ok, a.out.stage, a.labels[a.labels.length - 1]], [false, 'probe', 'probe:fable'])
  assert.ok(!a.labels.includes('spec-review:r2'))
  assert.equal(a.out.documents.spec_reviews[0].review.stakes, 'high', 'the round that ran is in the report')
  const b = await run({ ...APPROVED, docRounds: 2, maxModel: 'opus' }, over)
  replays(b, a, a.calls.length - 1)
  assert.equal(setIn(b.calls, 'spec-review:r2'), 'opus/xhigh')
})

test('a lane that loses fable goes on at opus xhigh, never weaker than the agent it follows, and the report says what ran', async () => {
  const crit = { 'plan-doc': planWith([{ ...TASKS[0], risk: 'critical' }, TASKS[1]]) }
  const back = { 'impl:t1': { slice_results: [{ id: 't1', status: 'partial', blocked_by: 'too_hard', handover: 'h', files_touched: [], notes: '' }] } }
  const a = await run(APPROVED, { ...crit, ...back }, { dead: ['fable'] })
  assert.deepEqual(a.labels.filter((l) => l.startsWith('impl:t1')), ['impl:t1', 'impl:t1:up', 'impl:t1:up:fb-opus'])
  assert.equal(setIn(a.calls, 'impl:t1:up:fb-opus'), 'opus/xhigh')
  assert.ok(a.out.auto.lanes.includes('impl:t1:up: opus/xhigh (fallback from fable/high)'), a.out.auto.lanes.join(', '))
  assert.deepEqual([a.out.auto.slices[0].handed_back.model, a.out.auto.slices[0].handed_back.effort], ['opus', 'xhigh'])
  assert.deepEqual(a.out.models.implement_by_slice, { t1: 'opus', t2: 'sonnet' })
  const b = await run(APPROVED, { ...crit, ...back })
  assert.deepEqual(b.out.models.implement_by_slice, { t1: 'fable', t2: 'sonnet' }, 'who finished the slice, not who began it')
  const fixed = await run({ ...APPROVED, auto: false, docJudge: 'fable', probeModels: false }, {}, { dead: ['fable'] })
  assert.equal(setIn(fixed.calls, 'spec-review:r1:fb-opus'), 'opus/high', 'auto:false keeps v2.0.0\'s fallback')
  assert.equal(fixed.out.models.doc_review, 'opus')
  const pinned = await run({ ...APPROVED, docJudge: 'fable', effort: 'medium', probeModels: false }, {}, { dead: ['fable'] })
  assert.equal(setIn(pinned.calls, 'spec-review:r1:fb-opus'), 'opus/medium')
})

test('a plan the slicer has to cut keeps the levels its review ended with', async () => {
  const three = [1, 2, 3].map((n) => ({ ...TASKS[1], n, title: 't' + n, files: ['src/' + n + '.js'] }))
  const { out, calls } = await run({ ...APPROVED, maxSlices: 2 }, { 'plan-doc': planWith(three),
    'plan-review:r1': planReview([planFinding({ tasks: [3] })]),
    'plan-index': planWith(three.map((t) => (t.n === 2 ? { ...t, risk: 'critical', risk_why: 'locks' } : t))),
    slice: { shared_context: 'ctx', task_summary: 'b', uncovered: [], slices: [
      { ...SLICES[0], tasks: [1, 2], risk: 'standard', risk_why: 'x' }, { ...SLICES[1], tasks: [3], risk: 'hard', risk_why: 'y' }] } })
  assert.match(promptIn(calls, 'slice'), /Task 2 — t2 — [^\n]* — level critical: locks/)
  assert.match(promptIn(calls, 'slice'), /Task 3 — t3 — [^\n]* — level standard/)
  assert.deepEqual(out.auto.slices.map((x) => [x.level, x.rated]), [['critical', 'standard'], ['hard', undefined]])
  assert.match(out.auto.slices[0].raised_because, /task 2/)
})

test('an effort pin still leaves the stronger model to hand a slice to', async () => {
  const back = { 'impl:*': (l) => ({ slice_results: [{ id: l.split(':')[1], status: 'partial', blocked_by: 'too_hard', handover: 'h', files_touched: [], notes: '' }] }) }
  const { calls } = await run({ ...APPROVED, effort: 'high' }, back)
  assert.deepEqual(['impl:t1', 'impl:t1:up', 'impl:t2', 'impl:t2:up'].map((l) => setIn(calls, l)), ['opus/high', 'fable/high', 'sonnet/high', 'opus/high'])
})

test('a finding in a critical slice\'s file, or a critical one anywhere, gets the patcher at xhigh', async () => {
  const review = (f) => ({ ...table()['adversary:r0'], findings: [{ id: 'F1', severity: 'major', claim: 'bug', failure_scenario: 'x', ...f }] })
  const crit = { 'plan-doc': planWith([{ ...TASKS[0], risk: 'critical' }, TASKS[1]]) }
  const at = async (f, over) => setIn((await run(APPROVED, { ...over, 'adversary:r0': review(f) })).calls, 'patch:r0:F1')
  assert.equal(await at({ file: 'src/a.js', requirement: 'R2' }, crit), 'opus/xhigh', 'it names the routine slice\'s requirement and sits in the critical file')
  assert.equal(await at({ file: 'src/b.js', requirement: 'R2' }, crit), 'opus/high')
  assert.equal(await at({ file: 'src/b.js', severity: 'critical' }), 'opus/xhigh')
})

test('a plan with code carries the levels in the file too, where the index reads them', async () => {
  const { calls } = await run({ ...BASE_ARGS, planStyle: 'code' })
  for (const l of ['plan-doc']) assert.match(promptIn(calls, l), /\*\*Risk:\*\*[\s\S]*critical: adversarial or unbounded input/)
  assert.match(promptIn(calls, 'plan-review:r1'), /A level you raise is a finding of its own/)
  const contract = await run(BASE_ARGS)
  assert.match(promptIn(contract.calls, 'plan-doc'), /\*\*Risk:\*\*[\s\S]*critical: adversarial or unbounded input/)
  assert.equal(promptIn(contract.calls, 'plan-doc').split('**Risk:**').length, 2, 'said once')
})

test('a slice its author did not finish and no review finding mentions makes the run not ok', async () => {
  const partial = { 'impl:t2': { slice_results: [{ id: 't2', status: 'partial', blocked_by: 'outside', files_touched: [], notes: 'the API is down' }] } }
  const clean = { ...table()['adversary:r0'], clean: true, findings: [] }
  const a = await run(APPROVED, { ...partial, 'adversary:r0': clean })
  assert.equal(a.out.ok, false)
  assert.match(a.out.not_ok.join(' | '), /not finished by their own report[^|]*t2/)
  const b = await run(APPROVED, { ...partial, 'adversary:r0': { ...clean, clean: false, findings: [{ id: 'F1', severity: 'major', file: 'src/b.js', claim: 'half', failure_scenario: 'x' }] } })
  assert.equal(b.out.ok, true, 'the finding was patched and the re-review found nothing: ' + b.out.not_ok.join(' | '))
})

test('auto:false: the plan review raises nothing, the reviewer count is fixed, and arguments it does not read are named', async () => {
  const over = { 'plan-review:r1': planReview([1, 2, 3].map((i) => planFinding({ id: 'F' + i, tasks: [2] }))), 'plan-index': planWith(TASKS) }
  const a = await run({ ...APPROVED, auto: false, stakes: 'high', maxModel: 'opus' }, over)
  assert.equal(setIn(a.calls, 'impl:t2'), 'sonnet/high')
  assert.ok(a.logs.some((l) => /ignoring stakes and maxModel: auto is off/.test(l)))
  const s = await run({ task: 'x', from: 'slices', maxUsd: 90, auto: false, slices: [{ ...SLICES[0], risk: 'critical' }] })
  assert.ok(!s.labels.includes('requirements:r0'))
})

test('a pin that names fable is probed, and a session without fable is told the whole way out at once', async () => {
  for (const pin of [{ docWriter: 'fable' }, { docJudge: 'fable' }]) {
    const r = await run({ ...BASE_ARGS, ...pin }, { 'probe:fable': { ok: true } })
    assert.ok(r.labels.indexOf('probe:fable') >= 0 && r.labels.indexOf('probe:fable') < r.labels.indexOf('recon'), JSON.stringify(pin))
  }
  const c = await run({ ...APPROVED, coder: 'fable' }, { 'probe:fable': null })
  assert.match(c.out.error, /without that pin and with maxModel:'opus'/)
})

test('the estimate prices what each lane will really run on', async () => {
  const est = async (over, args) => (await run({ ...BASE_ARGS, ...args }, over)).out.estimate.breakdown
  const crit = await est({ 'plan-doc': planWith([{ ...TASKS[0], risk: 'critical' }, { ...TASKS[1], risk: 'standard' }]) })
  const plain = await est({ 'plan-doc': planWith([TASKS[0], { ...TASKS[1], risk: 'hard' }]) })
  const perToken = (l) => l.out_mtok
  assert.ok(Math.abs(perToken(crit['ahead:implement_critical']) / (perToken(plain['ahead:implement_hard']) / 2) - 1.5 * 1.25 / 0.95) < 0.05, 'a critical slice is bigger and thinks harder')
  assert.deepEqual([crit['ahead:patch'].effort, plain['ahead:patch'].effort], ['xhigh', 'high'])
  const high = await est(HIGH)
  assert.ok(high['done:doc_review'].out_mtok > 2 * plain['done:doc_review'].out_mtok, 'fable writes more than twice what opus does in a document review')
  assert.deepEqual([plain['done:doc_review'].measured, plain['done:plan_review'].measured], [true, false], 'nobody has measured the review of a contract')
  const asked = await est({ spec: { ...table().spec, open_questions: [{ id: 'q', question: 'q', options: [{ option: 'a', consequence: 'b' }], recommended: 'a', why: 'w' }] } }, { answers: { 'spec:q': 'a' } })
  assert.ok(asked['done:answers'])
})

test('the editor and the author of the owner\'s answers follow the stakes, on opus', async () => {
  const q = { ...table().spec, open_questions: [{ id: 'q', question: 'q', options: [{ option: 'a', consequence: 'b' }], recommended: 'a', why: 'w' }] }
  const at = async (stakes) => {
    const { calls } = await run({ ...APPROVED, stakes, answers: { 'spec:q': 'a' } }, { spec: q, 'probe:fable': { ok: true },
      'spec-review:r1': { ...table()['spec-review:r1'], commit_sha: 's1' }, 'spec-edit:r1': { commit_sha: 's3', document_diff_stat: ' docs/specs/2026-09-11-x.md | 4 ++--', summary: 's' } })
    return ['spec-edit:r1', 'spec-answers'].map((l) => setIn(calls, l))
  }
  assert.deepEqual(await at('high'), ['opus/high', 'opus/high'])
  assert.deepEqual(await at('low'), ['opus/medium', 'opus/medium'])
})

test('a small low-stakes run has one first reviewer, and no slice is sent up when the token budget is nearly gone', async () => {
  const small = await run({ ...APPROVED, stakes: 'low' })
  assert.ok(!small.labels.includes('requirements:r0'))
  const back = { 'impl:t1': { slice_results: [{ id: 't1', status: 'partial', blocked_by: 'too_hard', handover: 'h', files_touched: [], notes: '' }] } }
  let left = 1e6
  const broke = await run(APPROVED, { 'impl:t1': () => { left = 1000; return back['impl:t1'] } }, { budget: { total: 1e6, spent: () => 1e6 - left, remaining: () => left } })
  assert.ok(broke.labels.includes('impl:t1') && !broke.labels.includes('impl:t1:up'))
  assert.ok(broke.logs.some((l) => /handed back as too hard, but the token budget is nearly gone/.test(l)))
})

test('the prompts ask for what the tables need', async () => {
  const { calls } = await run(APPROVED, { recon: { ...RECON, stakes: 'normal', stakes_why: 'a visible bug' }, 'impl:t2': null,
    'impl:t1': { slice_results: [{ id: 't1', status: 'done', files_touched: [], notes: '', least_sure: 'src/a.js:9, an empty name' }] } })
  assert.match(promptIn(calls, 'recon'), /THE STAKES\. What would a mistake in this task cost/)
  assert.match(promptIn(calls, 'spec-review:r1'), /The run is rated `normal`\s+so far \(a visible bug\)/)
  assert.match(promptIn(calls, 'adversary:r0'), /least sure of: src\/a\.js:9, an empty name/)
  assert.match(promptIn(calls, 'adversary:r0'), /t2 \(src\/b\.js\) — its implementer returned nothing/)
  const sliced = await run(SLICED)
  assert.match(promptIn(sliced.calls, 'slice'), /routine: mechanical[\s\S]*critical: adversarial or unbounded input/)
})

// --- several runs at once: args.workdir -------------------------------------------------
const WD = '/work/wt/app-b'
const AT_WD = { ...RECON, toplevel: WD }

test('workdir stands in front of every lane\'s prompt, the fallback\'s too, and nowhere without it', async () => {
  const { out, calls } = await run({ ...BASE_ARGS, workdir: WD + '/', approveEstimate: true }, { recon: AT_WD,
    'impl:t1': (label) => (/:fb-/.test(label) ? { slice_results: [{ id: 't1', status: 'done', commit_sha: 'c1', files_touched: [], checks_run: 'x', checks_passed: true }] } : null) })
  assert.equal(out.paused, false)
  const lanes = calls.filter((c) => !c.label.startsWith('probe:'))
  assert.ok(lanes.some((c) => c.label === 'impl:t1:fb-fable'), 'the fallback ran')
  for (const c of lanes) {
    assert.ok(c.prompt.startsWith('WHERE YOU WORK'), c.label)
    assert.ok(c.prompt.includes('`cd ' + WD + ' && `'), c.label)
  }
  for (const c of calls.filter((x) => x.label.startsWith('probe:'))) assert.ok(!c.prompt.includes(WD), c.label)
  const without = await run({ ...BASE_ARGS, approveEstimate: true })
  for (const c of without.calls) assert.ok(!/WHERE YOU WORK/.test(c.prompt), c.label)
})

test('a run that is not where workdir says stops at recon, before any document', async () => {
  for (const toplevel of ['/work/wt/app-a', undefined, '', WD + '/packages/x', '/work/wt/app-b-2']) {
    const { out, labels } = await run({ ...BASE_ARGS, workdir: WD }, { recon: { ...RECON, toplevel } })
    assert.equal(out.ok, false)
    assert.equal(out.stage, 'recon')
    assert.ok(out.error.includes(WD), out.error)
    assert.match(out.error, /NEW run/, 'a resume would replay the wrong answer')
    assert.equal(labels[labels.length - 1], 'recon', 'nothing after recon was paid for')
  }
  const repo = await run({ ...BASE_ARGS, workdir: WD }, { recon: { ...RECON, is_git_repo: false, toplevel: '' } })
  assert.match(repo.out.error, /not a git repository/)
  assert.ok(repo.out.error.includes(WD), 'and says which folder it looked at')
})

test('a workdir that is not an absolute path is refused before anything is spent', async () => {
  for (const workdir of ['../app-b', 'app-b', '~/app-b', '/', '/work/../app-b', '/work/a\nb', 7, {}]) {
    let calls = 0
    await assert.rejects(engine({ ...BASE_ARGS, workdir }, async () => { calls++ }, async () => [], () => {}, () => {}, () => {}, { total: null, spent: () => 0, remaining: () => Infinity }), /workdir/)
    assert.equal(calls, 0)
  }
})

test('workdir is in every result a parallel orchestrator has to tell apart, and the diff command works from any folder', async () => {
  const gate = await run({ ...BASE_ARGS, workdir: WD }, { recon: AT_WD })
  assert.equal(gate.out.stage, 'estimate')
  assert.equal(gate.out.workdir, WD)
  const asked = await run({ ...BASE_ARGS, workdir: WD }, { recon: { ...AT_WD, owner_questions: [
    { id: 'Q1', question: 'q', options: [{ label: 'a', consequence: 'x' }, { label: 'b', consequence: 'y' }], recommended: 'a', why: 'w' }] } })
  assert.equal(asked.out.stage, 'idea')
  assert.equal(asked.out.workdir, WD)
  const { out, logs } = await run({ ...BASE_ARGS, workdir: WD, approveEstimate: true }, { recon: AT_WD })
  assert.equal(out.workdir, WD)
  assert.equal(out.diff_command, 'git -C ' + WD + ' diff ' + SHA + '..HEAD')
  assert.ok(logs[0].includes(WD), 'the progress view names the folder first: ' + logs[0])
  const plain = await run({ ...BASE_ARGS, approveEstimate: true }, { recon: { ...RECON, toplevel: '/work/app' } })
  assert.equal(plain.out.workdir, '/work/app', 'without the argument it is the checkout recon found')
  assert.equal(plain.out.diff_command, 'git diff ' + SHA + '..HEAD')
})

test('a folder name the shell would split is quoted wherever a lane has to type it', async () => {
  const dir = "/work/my app's"
  const { out, calls } = await run({ ...BASE_ARGS, workdir: dir, approveEstimate: true }, { recon: { ...RECON, toplevel: dir } })
  assert.ok(calls.find((c) => c.label === 'recon').prompt.includes("`cd '/work/my app'\\''s' && `"))
  assert.equal(out.diff_command, "git -C '/work/my app'\\''s' diff " + SHA + '..HEAD')
})

test('absolute paths under the checkout are the same files as relative ones: collisions and patch groups see through them', async () => {
  const { out, labels } = await run({ ...SLICED, workdir: WD }, { recon: AT_WD,
    slice: { shared_context: 'ctx', task_summary: 'brief', uncovered: [], slices: [SLICES[0], { ...SLICES[1], files: [WD + '/src/b.js'] }] },
    'impl:s1': { slice_results: [{ id: 's1', status: 'done', commit_sha: 'c1', files_touched: [WD + '/src/a.js', WD + '/src/b.js'], checks_run: 'x', checks_passed: true }] },
    'adversary:r0': { clean: false, diff_reviewed: true, executed: true, commands_run: 'x', output_tail: 'ok', summary: 'two', findings: [
      { id: 'F1', severity: 'major', file: WD + '/src/a.js', claim: 'bug', failure_scenario: 'x' },
      { id: 'F2', severity: 'major', file: 'src/a.js', claim: 'bug 2', failure_scenario: 'y' }] } })
  assert.deepEqual(out.footprint_violations.map((v) => [v.slice, v.file, v.collides_with]), [['s1', 'src/b.js', ['s2']]])
  assert.ok(labels.includes('patch:r0:F1+r0:F2'), 'one patcher for the one file: ' + labels.join(','))
  assert.deepEqual(out.plan.slices[1].files, ['src/b.js'])
})

test('the defect hunt looks for commits that went to another checkout or came from one, with workdir or without', async () => {
  for (const extra of [{}, { workdir: WD }]) {
    const { calls } = await run({ ...BASE_ARGS, ...extra, approveEstimate: true }, { recon: AT_WD })
    assert.match(calls.find((c) => c.label === 'adversary:r0').prompt, /git merge-base --is-ancestor/)
    assert.ok(!/merge-base --is-ancestor/.test(calls.find((c) => c.label === 'requirements:r0').prompt))
  }
})
