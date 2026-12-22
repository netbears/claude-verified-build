'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { loadHelpers } = require('./load-helpers')

const H = loadHelpers([
  'normPath', 'expandBraces', 'pathsOverlap', 'declaredFiles', 'groupByFileConflict',
  'severityRank', 'mergePrices', 'priceOf', 'lineCost', 'estimateRun',
  'namespaced', 'parseAnswers', 'collectForOrchestrator', 'looksLikePath',
  'footprintViolations', 'patchFootprint', 'judgeReview', 'timingByPhase',
], { consts: ['DEFAULT_PRICES', 'QUESTION_ITEMS', 'RECON_SCHEMA'] })

test('recon must report today as a YYYY-MM-DD date: required, with a pattern the runtime enforces', () => {
  assert.ok(H.RECON_SCHEMA.required.includes('today'))
  const re = new RegExp(H.RECON_SCHEMA.properties.today.pattern)
  assert.ok(re.test('2026-09-11'))
  assert.ok(!re.test('11 Sep 2026') && !re.test(''))
})

const ids = (groups) => groups.map((g) => g.slices.map((s) => s.id).join('>'))

test('normPath collapses separators, ./ and .. segments', () => {
  assert.equal(H.normPath('./src/a.py'), 'src/a.py')
  assert.equal(H.normPath('src\\a.py'), 'src/a.py')
  assert.equal(H.normPath('.//src/./a.py/'), 'src/a.py')
  assert.equal(H.normPath('/src/a.py'), 'src/a.py')
  assert.equal(H.normPath('src/../src/a.py'), 'src/a.py')
  assert.equal(H.normPath('a/b/../../c.py'), 'c.py')
})

test('expandBraces expands one and two brace groups', () => {
  assert.deepEqual(H.expandBraces('src/{a,b}.py'), ['src/a.py', 'src/b.py'])
  assert.deepEqual(H.expandBraces('src/{a,b}/{c,d}.py'), ['src/a/c.py', 'src/a/d.py', 'src/b/c.py', 'src/b/d.py'])
  assert.deepEqual(H.expandBraces('plain.py'), ['plain.py'])
})

test('pathsOverlap: equal, directory prefix, glob, and disjoint', () => {
  assert.equal(H.pathsOverlap('src/a.py', 'src/a.py'), true)
  assert.equal(H.pathsOverlap('modules/vpc', 'modules/vpc/main.tf'), true)
  assert.equal(H.pathsOverlap('modules/vpc/main.tf', 'modules/vpc'), true)
  assert.equal(H.pathsOverlap('modules/vpc', 'modules/vpc2/main.tf'), false)
  assert.equal(H.pathsOverlap('src/*.py', 'src/a.py'), true)
  assert.equal(H.pathsOverlap('src/**/*.py', 'src/deep/a.py'), true)
  assert.equal(H.pathsOverlap('src/*.py', 'lib/a.py'), false)
  assert.equal(H.pathsOverlap('src/a.py', 'src/b.py'), false)
})

test('a slice that bridges two groups keeps the plan order', () => {
  const g = H.groupByFileConflict([
    { id: 's1', files: ['a.py'] }, { id: 's2', files: ['b.py'] }, { id: 's3', files: ['a.py', 'b.py'] },
  ])
  assert.deepEqual(ids(g), ['s1>s2>s3'])
})

test('groups stay in first-appearance order and disjoint slices stay apart', () => {
  const g = H.groupByFileConflict([
    { id: 's1', files: ['a.py'] }, { id: 's2', files: ['b.py'] }, { id: 's3', files: ['c.py'] }, { id: 's4', files: ['a.py'] },
  ])
  assert.deepEqual(ids(g), ['s1>s4', 's2', 's3'])
})

test('a directory, a glob and a dot-dot path collide with the files they cover', () => {
  assert.equal(H.groupByFileConflict([{ id: 's1', files: ['modules/vpc'] }, { id: 's2', files: ['modules/vpc/main.tf'] }]).length, 1)
  assert.equal(H.groupByFileConflict([{ id: 's1', files: ['src/*.py'] }, { id: 's2', files: ['src/a.py'] }]).length, 1)
  assert.equal(H.groupByFileConflict([{ id: 's1', files: ['src/../src/a.py'] }, { id: 's2', files: ['src/a.py'] }]).length, 1)
})

test('a slice with no files runs alone and is logged', () => {
  const g = H.groupByFileConflict([{ id: 's1', files: [] }, { id: 's2', files: ['a.py'] }])
  assert.equal(g.length, 2)
  assert.ok(H.logs.some((l) => l.includes('s1') && l.includes('no files')))
})

test('mergePrices keeps every default a partial override does not name', () => {
  const p = H.mergePrices(H.DEFAULT_PRICES, { sonnet: { in: 3 } })
  assert.equal(p.sonnet.in, 3)
  assert.equal(p.sonnet.out, H.DEFAULT_PRICES.sonnet.out)
  assert.equal(p.sonnet.cache_read, H.DEFAULT_PRICES.sonnet.cache_read)
  assert.deepEqual(p.opus, H.DEFAULT_PRICES.opus)
  const q = H.mergePrices(H.DEFAULT_PRICES, { sonnet: { in: 'x' }, bogus: 1 })
  assert.equal(q.sonnet.in, H.DEFAULT_PRICES.sonnet.in)
  assert.equal(q.bogus, undefined)
})

test('prices are the list prices read on 2026-12-22: fable costs twice opus, except for cache reads', () => {
  const P = H.DEFAULT_PRICES
  for (const k of ['in', 'out', 'cache_write']) assert.equal(P.fable[k], 2 * P.opus[k], k)
  assert.equal(P.fable.cache_read, P.opus.cache_read)
  assert.deepEqual(P.sonnet, { in: 2, out: 10, cache_read: 0.1, cache_write: 2.5 })
})

test('estimateRun never returns NaN or null and sums the lines', () => {
  const PROFILE = { implement: { model: 'sonnet', cache: 13, write: 0.17, out: 0.025, measured: true },
    spec: { model: 'opus', cache: 10, write: 0.3, out: 0.03, measured: false } }
  const e = H.estimateRun(PROFILE, H.DEFAULT_PRICES, { spec: 1 }, { implement: 3, unknown: 5, verify: 0 })
  assert.ok(Number.isFinite(e.spent_usd) && e.spent_usd > 0)
  assert.ok(Number.isFinite(e.ahead_usd) && e.ahead_usd > 0)
  assert.equal(e.assumed_usd, e.spent_usd)
  assert.deepEqual(Object.keys(e.lines), ['done:spec', 'ahead:implement'])
})

test('namespaced prefixes ids with the stage and drops duplicates', () => {
  const out = H.namespaced('spec', [{ id: 'Q1' }, { id: 'spec:Q1' }, { id: 'plan:Q2' }, { id: '' }])
  assert.deepEqual(out.map((q) => q.id), ['spec:Q1', 'spec:Q2'])
})

test('parseAnswers accepts a list or an object and sorts by id so a resume prompt is order-independent', () => {
  const a = H.parseAnswers([{ id: 'spec:Q2', answer: 'b' }, { id: 'spec:Q1', answer: 'a' }, { id: '', answer: 'x' }])
  assert.deepEqual(a, [{ id: 'spec:Q1', answer: 'a' }, { id: 'spec:Q2', answer: 'b' }])
  const b = H.parseAnswers({ 'plan:Q1': 'y', 'spec:Q1': 'z' })
  assert.deepEqual(b.map((x) => x.id), ['plan:Q1', 'spec:Q1'])
  assert.deepEqual(H.parseAnswers(undefined), [])
})

test('collectForOrchestrator carries open, handed-off, deferred and unclosed patches, honouring re_raises', () => {
  const open = [
    { id: 'r1:F1', severity: 'major', claim: 'still broken', re_raises: 'r0:F2' },
    { id: 'r1:F2', severity: 'minor', claim: 'new one' },
  ]
  const rounds = [{
    round: 1,
    handed_off: [{ id: 'r0:F5', severity: 'minor', claim: 'minor' }],
    deferred: [{ id: 'r0:F6', severity: 'major', claim: 'deferred' }],
    patched: [
      { finding: { id: 'r0:F1', severity: 'critical' }, patch: { status: 'fixed' } },
      { finding: { id: 'r0:F2', severity: 'major' }, patch: { status: 'fixed' } },
      { finding: { id: 'r0:F3', severity: 'major' }, patch: { status: 'disputed', notes: 'evidence' } },
      { finding: { id: 'r0:F4', severity: 'major' }, patch: null },
    ],
  }]
  const out = H.collectForOrchestrator(open, rounds, true)
  const got = Object.fromEntries(out.map((f) => [f.id, f.source]))
  assert.equal(got['r1:F1'], 'final review')
  assert.equal(got['r1:F2'], 'final review')
  assert.equal(got['r0:F2'], undefined, 're-raised under r1:F1, so not duplicated')
  assert.equal(got['r0:F1'], undefined, 'fixed and not re-raised by the final review: closed')
  assert.match(got['r0:F3'], /disputed/)
  assert.match(got['r0:F4'], /no patch/)
  assert.match(got['r0:F5'], /handed off/)
  assert.match(got['r0:F6'], /deferred/)
  assert.deepEqual(out.map((f) => f.severity).slice(0, 4), ['major', 'major', 'major', 'major'])
  assert.equal(out[out.length - 1].severity, 'minor')
})

test('collectForOrchestrator with no final review carries every patched finding', () => {
  const rounds = [{ round: 1, handed_off: [], deferred: [],
    patched: [{ finding: { id: 'r0:F1', severity: 'major' }, patch: { status: 'fixed' } }] }]
  const out = H.collectForOrchestrator([], rounds, false)
  assert.equal(out.length, 1)
  assert.match(out[0].source, /no final review/)
})

test('looksLikePath accepts a markdown path and rejects prose', () => {
  assert.equal(H.looksLikePath('docs/specs/2026-09-11-x.md'), true)
  assert.equal(H.looksLikePath('  docs/plans/a.md '), true)
  assert.equal(H.looksLikePath('add a slugify helper'), false)
  assert.equal(H.looksLikePath('see docs/plans/a.md'), false)
})

test('severityRank ranks critical < major < minor and treats unknown as minor', () => {
  assert.ok(H.severityRank('critical') < H.severityRank('major'))
  assert.ok(H.severityRank('major') < H.severityRank('minor'))
  assert.equal(H.severityRank('weird'), H.severityRank('minor'))
})

test('a ** glob overlaps a file at zero depth as well as a nested one', () => {
  assert.equal(H.pathsOverlap('src/**/*.py', 'src/a.py'), true)
  assert.equal(H.pathsOverlap('src/**/*.py', 'src/deep/er/a.py'), true)
  assert.equal(H.pathsOverlap('src/**', 'src/a.py'), true)
  assert.equal(H.pathsOverlap('src/**/*.py', 'lib/a.py'), false)
})

test('nested braces expand to every leaf', () => {
  assert.deepEqual([...new Set(H.expandBraces('src/{a,{b,c}}.py'))].sort(), ['src/a.py', 'src/b.py', 'src/c.py'])
})

test('a slice with no files is an exclusive group: it may not run beside anything', () => {
  const g = H.groupByFileConflict([{ id: 's1', files: [] }, { id: 's2', files: ['a.py'] }])
  assert.equal(g.length, 2)
  assert.equal(g.find((x) => x.slices[0].id === 's1').exclusive, true)
  assert.equal(g.find((x) => x.slices[0].id === 's2').exclusive, false)
  assert.ok(H.logs.some((l) => l.includes('s1') && l.includes('no files')))
})

test('footprintViolations names a touched file that another group declared', () => {
  const groups = H.groupByFileConflict([{ id: 's1', files: ['a.py'] }, { id: 's2', files: ['b.py'] }, { id: 's3', files: ['c.py'] }])
  const built = [
    { slice: { id: 's1', files: ['a.py'] }, impl: { slice_results: [{ id: 's1', status: 'done', files_touched: ['./a.py', 'b.py'], notes: '' }] } },
    { slice: { id: 's2', files: ['b.py'] }, impl: { slice_results: [{ id: 's2', status: 'done', files_touched: ['b.py', 'docs/x.md'], notes: '' }] } },
    { slice: { id: 's3', files: ['c.py'] }, impl: null },
  ]
  const v = H.footprintViolations(built, groups)
  assert.deepEqual(v, [{ slice: 's1', file: 'b.py', collides_with: ['s2'] }])
})

test('patchFootprint takes every file a finding names, falling back to the single file', () => {
  assert.deepEqual(H.patchFootprint({ id: 'F1', file: 'src/a.py' }), ['src/a.py'])
  assert.deepEqual(H.patchFootprint({ id: 'F2', file: 'src/a.py', files: ['src/a.py', 'test/a.test.py'] }), ['src/a.py', 'test/a.test.py'])
  assert.deepEqual(H.patchFootprint({ id: 'F3' }), [])
})

test('namespaced keeps two different questions that collide on id, and drops only a true duplicate', () => {
  const out = H.namespaced('spec', [
    { id: 'Q1', question: 'Delete old rows?' },
    { id: 'Q1', question: 'Charge the card?' },
    { id: 'spec:Q1', question: 'Delete old rows?' },
  ])
  assert.deepEqual(out.map((q) => [q.id, q.question]), [['spec:Q1', 'Delete old rows?'], ['spec:Q1-2', 'Charge the card?']])
})

test('mergePrices ignores a negative override', () => {
  const p = H.mergePrices(H.DEFAULT_PRICES, { sonnet: { in: -3, out: 0 } })
  assert.equal(p.sonnet.in, H.DEFAULT_PRICES.sonnet.in)
  assert.equal(p.sonnet.out, 0)
})

test('judgeReview: clean needs the diff read, no findings, and the check run where the repo has one', () => {
  const base = { clean: true, diff_reviewed: true, executed: true, findings: [], summary: 's' }
  assert.equal(H.judgeReview(base, true).clean, true)
  assert.equal(H.judgeReview({ ...base, executed: false }, true).clean, false, 'a read-only review is not clean where checks exist')
  assert.equal(H.judgeReview({ ...base, executed: false }, false).clean, true, 'without checks, reading the diff is the whole gate')
  assert.equal(H.judgeReview({ ...base, diff_reviewed: false }, false).clean, false)
  assert.equal(H.judgeReview({ ...base, findings: [{ id: 'F1' }] }, true).clean, false)
  const j = H.judgeReview({ ...base, executed: false, dirty_paths: ' M a.js\n' }, true)
  assert.equal(j.claimed_clean, true)
  assert.equal(j.executed, false)
  assert.equal(j.dirty_paths, ' M a.js')
  assert.ok(H.logs.some((l) => /without running the check/.test(l)))
})

const SL = loadHelpers(['sliceArgErrors'])

test('sliceArgErrors: valid slices pass clean', () => {
  assert.deepEqual(SL.sliceArgErrors([
    { id: 's1', title: 'a', prompt: 'do a', files: ['src/a.js'], done_when: 'a passes' },
    { id: 's2', title: 'b', prompt: 'do b', files: [], done_when: 'b passes' },
  ], 15), [])
})

test('sliceArgErrors: not an array, and an empty array, are each one message', () => {
  assert.equal(SL.sliceArgErrors('nope', 15).length, 1)
  assert.equal(SL.sliceArgErrors(null, 15).length, 1)
  assert.equal(SL.sliceArgErrors([], 15).length, 1)
})

test('sliceArgErrors: a duplicate id is named in the message', () => {
  const errs = SL.sliceArgErrors([
    { id: 's1', title: 'a', prompt: 'p', files: [], done_when: 'd' },
    { id: 's1', title: 'b', prompt: 'p', files: [], done_when: 'd' },
  ], 15)
  assert.ok(errs.some((e) => /repeats id "s1"/.test(e)), errs.join(' | '))
})

test('sliceArgErrors: a missing prompt is reported', () => {
  const errs = SL.sliceArgErrors([{ id: 's1', title: 'a', prompt: '  ', files: [], done_when: 'd' }], 15)
  assert.ok(errs.some((e) => /has no prompt/.test(e)), errs.join(' | '))
})

test('sliceArgErrors: files must be an array of strings, but empty is fine', () => {
  const notArray = SL.sliceArgErrors([{ id: 's1', title: 'a', prompt: 'p', files: 'src/a.js', done_when: 'd' }], 15)
  assert.ok(notArray.some((e) => /needs files/.test(e)), notArray.join(' | '))
  const badEntry = SL.sliceArgErrors([{ id: 's1', title: 'a', prompt: 'p', files: ['src/a.js', 3], done_when: 'd' }], 15)
  assert.ok(badEntry.some((e) => /needs files/.test(e)), badEntry.join(' | '))
  assert.deepEqual(SL.sliceArgErrors([{ id: 's1', title: 'a', prompt: 'p', files: [], done_when: 'd' }], 15), [])
})

test('sliceArgErrors: more than max is refused, mentioning maxSlices', () => {
  const errs = SL.sliceArgErrors([
    { id: 's1', title: 'a', prompt: 'p', files: [], done_when: 'd' },
    { id: 's2', title: 'b', prompt: 'p', files: [], done_when: 'd' },
  ], 1)
  assert.ok(errs.some((e) => /exceed maxSlices/.test(e)), errs.join(' | '))
})

test('sliceArgErrors: a text field that is not a string is refused rather than coerced to "[object Object]"', () => {
  const errs = SL.sliceArgErrors([{ id: 1, title: { t: 'x' }, prompt: { text: 'do a' }, files: ['src/a.js'], done_when: ['when a'] }], 15)
  assert.ok(errs.some((e) => /\(1\) has no title/.test(e)), errs.join(' | '))
  assert.ok(errs.some((e) => /has no prompt/.test(e)) && errs.some((e) => /has no done_when/.test(e)), errs.join(' | '))
  assert.ok(errs.every((e) => !/has no id/.test(e)), 'a numeric id is fine: ' + errs.join(' | '))
  const objId = SL.sliceArgErrors([{ id: { x: 1 }, title: 'a', prompt: 'p', files: [], done_when: 'd' }], 15)
  assert.ok(objId.some((e) => /has no id/.test(e)), objId.join(' | '))
})

test('sliceArgErrors: extra fields on a slice are ignored', () => {
  assert.deepEqual(SL.sliceArgErrors([
    { id: 's1', title: 'a', prompt: 'p', files: [], done_when: 'd', extra: 'whatever', another: 1 },
  ], 15), [])
})

test('timingByPhase sums agent seconds per phase and keeps the lanes', () => {
  const t = H.timingByPhase([{ label: 'a', phase: 'Implement', seconds: 5 }, { label: 'b', phase: 'Implement', seconds: 7 }, { label: 'c', phase: null, seconds: 1 }], 20)
  assert.deepEqual(t.agent_seconds_by_phase, { Implement: 12, other: 1 })
  assert.equal(t.run_wall_clock_seconds, 20)
  assert.equal(t.lanes.length, 3)
})

// ---------------------------------------------------------------------------
// v2.0.0
// ---------------------------------------------------------------------------
const V2 = loadHelpers(['requirementGaps', 'slicesFromPlan', 'longestChain', 'mergeReviews', 'withCoverageFindings', 'patchResultFor',
  'chunk', 'runMetrics', 'docEditUnproven', 'severityRank', 'sliceArgErrors'])

test('requirementGaps compares ids without case or space, and tells a reasoned gap from a hole', () => {
  const g = V2.requirementGaps(
    [{ id: 'R1', text: 'a', where: 's' }, { id: 'R2', text: 'b', where: 's' }, { id: 'R3', text: 'c', where: 's', not_built_because: 'owner step' }],
    [{ n: 1, covers: [' r1 '] }, { n: 2 }])
  assert.deepEqual(g.unexplained.map((r) => r.id), ['R2'])
  assert.deepEqual(g.explained.map((r) => r.id), ['R3'])
  assert.deepEqual(V2.requirementGaps(undefined, undefined), { explained: [], unexplained: [] })
})

test('slicesFromPlan makes slices the orchestrator\'s own validator accepts, and treats a missing risk as hard', () => {
  const out = V2.slicesFromPlan({ global_constraints_lines: '5-9', tasks: [
    { n: 1, title: 'a', files: ['a.js'], lines: '10-20', covers: ['R1', 'R2'], risk: 'routine', done_when: 'x' },
    { n: 2, title: 'b', files: ['b.js'], lines: '', covers: [], done_when: ' ' }] }, 'p.md', 's.md')
  assert.deepEqual(out.map((s) => [s.id, s.risk]), [['t1', 'routine'], ['t2', 'hard']])
  assert.match(out[0].prompt, /R1, R2/)
  assert.match(out[0].prompt, /`s\.md`/)
  assert.ok(out[1].done_when.length > 10)
  assert.deepEqual(V2.sliceArgErrors(out, 15), [])
})

test('sliceArgErrors refuses a risk it does not know and accepts none', () => {
  const s = { id: 's1', title: 'a', prompt: 'p', files: [], done_when: 'd' }
  assert.match(V2.sliceArgErrors([{ ...s, risk: 'easy' }], 15)[0], /risk "easy"/)
  for (const risk of ['hard', 'routine', undefined]) assert.deepEqual(V2.sliceArgErrors([{ ...s, risk }], 15), [])
})

test('mergeReviews keeps both sets of findings apart, needs both to have read the diff, and keeps the tree state verbatim', () => {
  const hunt = { clean: false, diff_reviewed: true, executed: true, dirty_paths: ' M a.js', findings: [{ id: 'F1', severity: 'major' }], summary: 'h' }
  const trace = { clean: false, diff_reviewed: true, executed: false, findings: [{ id: 'F1', severity: 'minor', requirement: 'R2' }], summary: 't',
    coverage: [{ id: 'R1', status: 'met' }, { id: 'R2', status: 'partial', requirement: 'x', evidence: 'e' }, { id: 'R3', status: 'missing', requirement: 'y', evidence: 'e' }] }
  const m = V2.mergeReviews(trace, hunt)
  assert.deepEqual(m.findings.map((f) => f.id), ['F1', 'Q-F1', 'Q-req-R3'], 'R2 already has its finding')
  assert.equal(m.executed, true)
  assert.equal(m.dirty_paths, ' M a.js')
  assert.equal(V2.mergeReviews({ ...trace, diff_reviewed: false }, hunt).diff_reviewed, false)
  assert.equal(V2.mergeReviews(null, hunt), hunt)
  assert.equal(V2.mergeReviews(null, null), null)
  assert.equal(V2.mergeReviews(trace, null).executed, false)
})

test('patchResultFor matches the full id, then the short one, and never guesses between two', () => {
  const r = (finding_id) => ({ finding_id })
  assert.equal(V2.patchResultFor([r('r0:F1')], 'r0:F1', ['r0:F1']).finding_id, 'r0:F1')
  assert.equal(V2.patchResultFor([r('F1')], 'r0:F1', ['r0:F1', 'r0:F2']).finding_id, 'F1')
  assert.equal(V2.patchResultFor([r('F1')], 'r1:F1', ['r0:F1', 'r1:F1']), null)
  assert.equal(V2.patchResultFor(null, 'r0:F1', ['r0:F1']), null)
})

test('chunk and longestChain', () => {
  assert.deepEqual(V2.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assert.deepEqual(V2.chunk([], 2), [])
  assert.equal(V2.longestChain([{ slices: [1, 2] }, { slices: [1] }]), 2)
  assert.equal(V2.longestChain([]), 0)
})

test('runMetrics counts blocking findings only, and what a patch round left behind', () => {
  const f = (severity, re_raises) => ({ severity, ...(re_raises ? { re_raises } : {}) })
  const m = V2.runMetrics([{ risk: 'routine' }, {}], { findings: [f('critical'), f('major'), f('minor')], coverage: [{ status: 'missing' }] },
    { findings: [f('major', 'r0:F1'), f('major'), f('minor')] }, [{}])
  assert.deepEqual(m, { slices: 2, hard_slices: 1, first_review_blocking: 2, first_review_blocking_per_slice: 1, requirement_gaps: 1,
    after_patch_blocking: 2, after_patch_re_raised: 1, after_patch_new: 1 })
  assert.equal(V2.runMetrics([{}], { findings: [] }, { findings: [] }, []).after_patch_blocking, null)
  assert.equal(V2.runMetrics([], null, null, []).first_review_blocking_per_slice, null)
})

test('docEditUnproven: an untracked document proves its edit by a new sha256', () => {
  assert.equal(V2.docEditUnproven(1, 'bbb', '', '.verified-build/specs/x.md', 'aaa', false), null)
  assert.match(V2.docEditUnproven(1, 'aaa', '', '.verified-build/specs/x.md', 'aaa', false), /did not change/)
  assert.match(V2.docEditUnproven(1, '', '', '.verified-build/specs/x.md', 'aaa', false), /no sha256/)
  assert.equal(V2.docEditUnproven(0, '', '', 'x', 'aaa', false), null)
})
