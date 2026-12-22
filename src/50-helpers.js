// ---------------------------------------------------------------------------
// Pure helpers. No agent calls, no run state: paths and their overlap, slice
// grouping, prices, answers, finding ids, the review verdict, the orchestrator's
// list, the requirement ledger, the merge of the two first reviews, and the fold-in
// proof. test/helpers.test.js pulls these out by name, so keep each one a top-level
// `function name(...) {}`.
// ---------------------------------------------------------------------------
// Repo-relative paths for the same file arrive spelled differently ("./src/a.py",
// "src/a.py", "src\\a.py", "src/./a.py", "/src/a.py", "src/../src/a.py"). Conflict
// detection compares these strings, so an unnormalised pair reads as disjoint and two
// agents get sent at one file — the exact failure the grouping exists to prevent.
// Separators are collapsed, "." and ".." segments resolved, leading and trailing "/"
// dropped.
function normPath(p) {
  const raw = String(p || '').trim().replace(/\\/g, '/')
  const out = []
  for (const seg of raw.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') { out.pop(); continue }
    out.push(seg)
  }
  return out.join('/')
}

// args.workdir as the engine uses it: '' when it was not given, else an absolute path with
// forward slashes and no slash at the end. Anything else is refused before a token is spent:
// a relative path would be resolved against wherever the session happens to stand, which is
// what the argument exists to rule out.
function workdirArg(raw) {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) return ''
  const p = typeof raw === 'string' ? raw.trim().replace(/\\/g, '/').replace(/\/+$/, '') : ''
  if (!/^(\/|[A-Za-z]:\/)[^\n\r]+$/.test(p) || p.split('/').includes('..')) {
    throw new Error('build-verify-patch: args.workdir must be the absolute path of a checkout, as `git rev-parse --show-toplevel` prints it there; got ' + JSON.stringify(raw))
  }
  return p
}

// One word for the shell: quoted only when it holds something the shell would act on.
function shellWord(p) {
  return /^[\w@%+=:,./-]+$/.test(p) ? p : "'" + p.replace(/'/g, "'\\''") + "'"
}

// A lane that types absolute paths reports them too, and "/work/app/src/a.js" against a
// declared "src/a.js" would read as two files: two agents in one file, or a collision nobody
// sees. Only a path under the root changes.
function relativeTo(p, root) {
  const f = String(p == null ? '' : p).trim().replace(/\\/g, '/')
  return root && f.startsWith(root + '/') ? f.slice(root.length + 1) : String(p == null ? '' : p)
}

// Two declared paths overlap when they are the same file, when one is a directory
// holding the other ("modules/vpc" vs "modules/vpc/main.tf" — the slicer is told to
// declare directories for Terraform modules), or when one is a glob that could match
// the other. A glob is turned into a regex where `**` spans directories and `*` one
// segment; a glob against a glob overlaps when either's literal prefix covers the
// other. Under-detection sends two agents at one file, so when in doubt, overlap.
function pathsOverlap(a, b) {
  if (a === b) return true
  if (a.startsWith(b + '/') || b.startsWith(a + '/')) return true
  const ga = a.includes('*'), gb = b.includes('*')
  if (!ga && !gb) return false
  // `**/` spans zero or more directories (src/**/*.py covers src/a.py as well as
  // src/deep/a.py), a bare `**` spans anything, `*` one segment.
  const globRe = (g) => {
    let re = ''
    for (let i = 0; i < g.length; i++) {
      if (g.startsWith('**/', i)) { re += '(?:.*/)?'; i += 2; continue }
      if (g.startsWith('**', i)) { re += '.*'; i += 1; continue }
      if (g[i] === '*') { re += '[^/]*'; continue }
      re += g[i].replace(/[.+^${}()|[\]\\?]/, '\\$&')
    }
    return new RegExp('^' + re + '(/.*)?$')
  }
  if (ga && !gb) return globRe(a).test(b)
  if (gb && !ga) return globRe(b).test(a)
  const pa = a.slice(0, a.indexOf('*')), pb = b.slice(0, b.indexOf('*'))
  return pa.startsWith(pb) || pb.startsWith(pa)
}

// Planners write `src/{a,b}.py` for two files. Expand it, or the pair compares
// as one exotic path that matches nothing and both slices read as disjoint.
function expandBraces(p) {
  const m = /^(.*?)\{([^{}]*)\}(.*)$/.exec(p)
  if (!m) return [p]
  return m[2].split(',').flatMap((alt) => expandBraces(m[1] + alt.trim() + m[3]))
}

// A slice's declared footprint. Under-detection is the dangerous direction: it
// puts two agents inside one file at the same time. Over-detection costs only
// wall-clock, never context — so when in doubt, collide.
function declaredFiles(s, quiet) {
  const out = new Set()
  for (const raw of s.files || []) {
    for (const p of expandBraces(String(raw || ''))) {
      const f = normPath(p)
      if (!f) continue
      if (f.includes('*') && !quiet) {
        log('WARNING: slice ' + s.id + ' declared a glob (' + f + ') — it collides with every declared path it could match')
      }
      out.add(f)
    }
  }
  return out
}

// Slices that touch a common file cannot run concurrently. Union them into a
// group; the group's slices run SEQUENTIALLY — one agent each, never merged
// into one context — and groups run in parallel. A slice with no declared
// files gets its own group marked EXCLUSIVE, because an unknown footprint cannot
// be proven disjoint from anything: the engine runs such a group with nothing
// else live, after the grouped slices. Within a group the slices keep the PLAN'S order: a slice
// that bridges two earlier groups used to be appended ahead of the second
// group's slices, so Task 3 ran before the Task 2 it consumed from.
function groupByFileConflict(slices) {
  const groups = []
  slices.forEach((s, index) => {
    const files = declaredFiles(s)
    const entry = { slice: s, index }
    if (files.size === 0) {
      log('WARNING: slice ' + s.id + ' declared no files — footprint unknown, so it runs with nothing else live')
      groups.push({ entries: [entry], files })
      return
    }
    const hits = groups.filter((g) => [...files].some((f) => [...g.files].some((h) => pathsOverlap(f, h))))
    if (hits.length === 0) {
      groups.push({ entries: [entry], files })
      return
    }
    const target = hits[0]
    target.entries.push(entry)
    for (const f of files) target.files.add(f)
    for (const extra of hits.slice(1)) {
      target.entries.push(...extra.entries)
      for (const f of extra.files) target.files.add(f)
      const at = groups.indexOf(extra)
      if (at >= 0) groups.splice(at, 1)
    }
  })
  return groups
    .map((g) => ({ ...g, entries: g.entries.sort((a, b) => a.index - b.index) }))
    .sort((a, b) => a.entries[0].index - b.entries[0].index)
    .map((g) => ({ slices: g.entries.map((e) => e.slice), files: g.files, exclusive: g.files.size === 0 }))
}

// The orchestrator's slices (from:'slices') are checked here before anything is spent: a
// malformed slice is an argument error, not a lane's. Returns one message per problem,
// empty when the list is usable. The text fields must BE strings, not merely coerce to
// one: `String({text:'do a'})` is "[object Object]", and an implementer plus two review
// passes would be paid to build from it. `id` may also be a number (s1 or 1). `files` may
// be empty (an unknown footprint runs alone), but it must be a list of strings; extra
// fields are ignored.
function sliceArgErrors(raw, max) {
  if (!Array.isArray(raw)) return ['slices must be an array of {id, title, prompt, files, done_when}']
  if (!raw.length) return ['slices is empty']
  const out = []
  if (raw.length > max) out.push(raw.length + ' slices exceed maxSlices (' + max + ', which the engine caps at 20): this is not a small build')
  const seen = new Set()
  raw.forEach((s, i) => {
    const at = 'slices[' + i + ']'
    if (!s || typeof s !== 'object' || Array.isArray(s)) { out.push(at + ' is not an object'); return }
    const id = typeof s.id === 'string' || typeof s.id === 'number' ? String(s.id).trim() : ''
    if (!id) out.push(at + ' has no id (a string or a number)')
    else if (seen.has(id)) out.push(at + ' repeats id "' + id + '"')
    seen.add(id)
    for (const k of ['title', 'prompt', 'done_when']) {
      if (typeof s[k] !== 'string' || !s[k].trim()) out.push(at + (id ? ' (' + id + ')' : '') + ' has no ' + k + ' (a non-empty string)')
    }
    if (!Array.isArray(s.files) || s.files.some((f) => typeof f !== 'string' || !f.trim())) {
      out.push(at + (id ? ' (' + id + ')' : '') + ' needs files: an array of repo-relative path strings (empty is allowed and means an unknown footprint)')
    }
    if (s.risk != null && !LEVELS.includes(s.risk)) {
      out.push(at + (id ? ' (' + id + ')' : '') + ' has risk ' + JSON.stringify(s.risk) + ': only ' + LEVELS.map((l) => '"' + l + '"').join(', ') + ' (leave it out and the slice counts as hard)')
    }
  })
  return out
}

// The ledger against the tasks: which requirements no task covers. `unexplained` ones make
// the run not ok; `explained` ones carry the plan's reason and go to the orchestrator as
// notes. Ids are compared without case or surrounding space, because "r4 " and "R4" are
// the same requirement to everyone except a string comparison.
function requirementGaps(requirements, tasks) {
  const key = (x) => String(x == null ? '' : x).trim().toLowerCase()
  const covered = new Set((tasks || []).flatMap((t) => (t && t.covers) || []).map(key))
  const open = (requirements || []).filter((r) => r && key(r.id) && !covered.has(key(r.id)))
  const why = (r) => String(r.not_built_because || '').trim()
  return { explained: open.filter((r) => why(r)), unexplained: open.filter((r) => !why(r)) }
}

// One task is one slice, so the engine makes the slices itself: the slicer lane was an
// agent paid to copy the plan's own task list. The prompt is a pointer, never a paste.
// `levels`: { <task number>: taskLevel(...) } after the plan's review; without an entry the
// task's own rating stands.
function slicesFromPlan(doc, planPath, specPath, levels) {
  const constraints = doc.global_constraints_lines ? ' (lines ' + doc.global_constraints_lines + ')' : ''
  return (doc.tasks || []).map((t) => ({
    id: 't' + t.n,
    title: String(t.title || '').trim(),
    prompt: 'Build Task ' + t.n + ' of the plan `' + planPath + '`. Read, whole: its section "### Task ' + t.n + '"' +
      (t.lines ? ' (lines ' + t.lines + '; go by the heading if they have moved)' : '') + ' and "## Global Constraints"' + constraints + '.' +
      ((t.covers || []).length
        ? ' It delivers ' + t.covers.join(', ') + ': find those rows in the plan\'s "## Requirements" table' +
          (specPath ? ' and read the sections of the spec `' + specPath + '` they name.' : '.')
        : ''),
    files: (t.files || []).map(String),
    done_when: String(t.done_when || '').trim() || 'every Behaviour line of the task has a passing test and the check passes',
    risk: levelOf(((levels || {})[t.n] || {}).level || t.risk),
    risk_why: String(t.risk_why || '').trim(),
    ...((levels || {})[t.n] && levels[t.n].raised_because ? { rated: levels[t.n].rated, raised_because: levels[t.n].raised_because } : {}),
    covers: (t.covers || []).map(String),
  }))
}

// The longest run of slices that share files, i.e. what a plan costs in wall clock.
function longestChain(groups) {
  return (groups || []).reduce((n, g) => Math.max(n, g.slices.length), 0)
}

// After the implement phase: every file an implementer reports touching that is outside
// its declared set AND inside another group's declared set was edited while that group
// may have been live in the same tree. That is the collision the grouping exists to
// prevent, and no prompt can rule it out — so it is checked here and held against the run.
function footprintViolations(built, groups) {
  const out = []
  const groupOf = (id) => groups.find((g) => g.slices.some((x) => x.id === id))
  for (const b of built) {
    if (!b || !b.impl) continue
    const declared = [...declaredFiles(b.slice, true)]
    const mine = groupOf(b.slice.id)
    for (const r of b.impl.slice_results || []) {
      for (const raw of r.files_touched || []) {
        const f = normPath(raw)
        if (!f || declared.some((d) => pathsOverlap(f, d))) continue
        const collides = groups
          .filter((g) => g !== mine && [...g.files].some((h) => pathsOverlap(f, h)))
          .flatMap((g) => g.slices.map((x) => x.id))
        if (collides.length) out.push({ slice: b.slice.id, file: f, collides_with: collides })
      }
    }
  }
  return out
}

// A finding's footprint for patch grouping: every file the reviewer says a fix would
// touch (`files`, which should include the test file), else the single `file`, else
// nothing — and nothing means an exclusive group.
function patchFootprint(f) {
  if (Array.isArray(f.files) && f.files.length) return f.files.map(String)
  return f.file ? [String(f.file)] : []
}

// The two first reviews as one. Findings are kept from both, the requirement trace's under
// ids of their own ("Q-F1"), and a requirement it marked partial or missing without
// writing the finding becomes one, so a gap cannot be reported and then not acted on. The
// diff counts as read only if both read it; the check is the defect hunt's to run. Exact
// duplicates are not hunted down: findings on one file reach one patcher together.
function mergeReviews(trace, hunt) {
  if (!trace || !hunt) return trace ? withCoverageFindings(trace, 'Q-') : hunt || null
  const t = withCoverageFindings(trace, 'Q-')
  return {
    ...hunt,
    clean: hunt.clean === true && t.clean === true,
    diff_reviewed: hunt.diff_reviewed === true && t.diff_reviewed === true,
    // Kept verbatim: the leading space of a `git status --porcelain` line means something.
    dirty_paths: [hunt.dirty_paths, t.dirty_paths].map((d) => String(d || '')).find((d) => d.trim()) || '',
    findings: [...(hunt.findings || []), ...t.findings],
    coverage: t.coverage || [],
    summary: 'Defects: ' + String(hunt.summary || '') + '\nRequirements: ' + String(t.summary || ''),
  }
}

function withCoverageFindings(rev, prefix) {
  const findings = (rev.findings || []).map((f) => ({ ...f, id: prefix + String(f.id).replace(/^\w+:/, '') }))
  const named = new Set(findings.map((f) => String(f.requirement || '').trim().toLowerCase()).filter(Boolean))
  for (const c of rev.coverage || []) {
    if (!c || (c.status !== 'partial' && c.status !== 'missing')) continue
    if (named.has(String(c.id).trim().toLowerCase())) continue
    findings.push({ id: prefix + 'req-' + c.id, severity: 'major', requirement: c.id,
      claim: 'Requirement ' + c.id + ' is ' + c.status + ': ' + c.requirement, failure_scenario: String(c.evidence || '') })
  }
  return { ...rev, findings, clean: rev.clean === true && findings.length === 0 }
}

// The patcher's answer for one finding. Agents drop the round prefix ("F1" for "r0:F1"), and
// an answer lost to that would send a fixed finding back to the orchestrator as failed. The
// short form counts only while it points at one finding of the group.
function patchResultFor(results, id, groupIds) {
  const list = results || []
  const short = (x) => String(x == null ? '' : x).trim().replace(/^r\d+:/, '')
  const exact = list.find((r) => String(r.finding_id).trim() === id)
  if (exact) return exact
  if ((groupIds || []).filter((g) => short(g) === short(id)).length > 1) return null
  return list.find((r) => String(r.finding_id).trim() === short(id)) || null
}

// A patch group's findings in portions one agent can hold, worst first.
function chunk(list, size) {
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

// Which slices a finding is about: the ones that deliver the requirement it names, else the
// ones that declared its file. Empty when nothing matches (a file no slice declared).
function slicesOfFinding(f, slices) {
  const key = (x) => String(x == null ? '' : x).trim().toLowerCase()
  const byRequirement = f.requirement ? (slices || []).filter((s) => (s.covers || []).some((c) => key(c) === key(f.requirement))) : []
  if (byRequirement.length) return byRequirement
  const files = f.file ? [f.file] : f.files || []
  return (slices || []).filter((s) => (s.files || []).some((d) => files.some((x) => pathsOverlap(normPath(x), normPath(d)))))
}

// Is critical code involved? Asked of the requirement AND of the file, because a finding can
// name a routine slice's requirement and sit in a critical slice's file.
function touchesCritical(f, slices) {
  return [...slicesOfFinding(f, slices), ...slicesOfFinding({ ...f, requirement: '' }, slices)].some((s) => levelOf(s.risk) === 'critical')
}

// Findings, hand-backs and slices per level: what says whether a level is set right. A
// finding that fits several slices is shared out between them.
function metricsByLevel(slices, findings, escalations) {
  const out = {}
  for (const s of slices || []) {
    const l = out[levelOf(s.risk)] = out[levelOf(s.risk)] || { slices: 0, blocking: 0, handed_back: 0 }
    l.slices++
    if ((escalations || []).some((e) => e.slice === s.id)) l.handed_back++
  }
  let unmatched = 0
  for (const f of findings || []) {
    const hit = slicesOfFinding(f, slices)
    if (!hit.length) unmatched++
    for (const s of hit) out[levelOf(s.risk)].blocking += 1 / hit.length
  }
  for (const l of Object.values(out)) l.blocking = +l.blocking.toFixed(2)
  return { levels: out, blocking_without_a_slice: unmatched }
}

// The figures the next tuning argument needs, from the run's own record: how many
// blocking (critical or major) findings the first review raised per slice, and what a
// patch round left behind. `after_patch_new` is what the re-review raised that no earlier
// finding covers: caused by a patch, or missed the first time.
function runMetrics(slices, firstReview, finalReview, rounds, escalations) {
  const blocking = (rev) => ((rev && rev.findings) || []).filter((f) => f.severity === 'critical' || f.severity === 'major')
  const first = blocking(firstReview)
  const last = (rounds || []).length ? blocking(finalReview) : []
  const n = (slices || []).length
  return {
    slices: n,
    by_level: metricsByLevel(slices, first, escalations),
    first_review_blocking: first.length,
    first_review_blocking_per_slice: n ? +(first.length / n).toFixed(2) : null,
    requirement_gaps: ((firstReview && firstReview.coverage) || []).filter((c) => c.status === 'partial' || c.status === 'missing').length,
    after_patch_blocking: (rounds || []).length ? last.length : null,
    after_patch_re_raised: last.filter((f) => f.re_raises).length,
    after_patch_new: last.filter((f) => !f.re_raises).length,
  }
}

// Seconds per phase, summed over its lanes, plus the run's wall clock so far. Lanes
// that ran in parallel are summed, not overlapped: the figure is agent time, and
// the run total is the wall clock.
function timingByPhase(timings, runSeconds) {
  const by = {}
  for (const t of timings || []) { by[t.phase || 'other'] = (by[t.phase || 'other'] || 0) + (t.seconds || 0) }
  return { run_wall_clock_seconds: runSeconds, agent_seconds_by_phase: by, lanes: timings || [] }
}

function severityRank(sev) {
  if (sev === 'critical') return 0
  if (sev === 'major') return 1
  return 2
}

// A price override is merged per field and only where the value is a finite number;
// a model the defaults do not know is ignored (the estimate has no profile row for it).
function mergePrices(defaults, override) {
  const out = {}
  for (const model of Object.keys(defaults)) {
    out[model] = { ...defaults[model] }
    const row = override && typeof override === 'object' && override[model] && typeof override[model] === 'object' ? override[model] : null
    if (!row) continue
    for (const k of Object.keys(defaults[model])) {
      if (Number.isFinite(row[k]) && row[k] >= 0) out[model][k] = row[k]
    }
  }
  return out
}

// args.answers as a list of {id, answer} or an {id: answer} object, sorted by id.
function parseAnswers(raw) {
  let list = []
  if (Array.isArray(raw)) {
    list = raw.filter((a) => a && a.id).map((a) => ({ id: String(a.id), answer: String(a.answer || '') }))
  } else if (raw && typeof raw === 'object') {
    list = Object.keys(raw).map((k) => ({ id: String(k), answer: String(raw[k] || '') }))
  }
  return list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

// Everything the orchestrator must close by hand, at EVERY severity, sorted critical
// first: what the final review left standing; every finding a round handed off (below
// PATCH_SEVERITY) or deferred (past the per-round cap); and every finding a round tried
// to patch that did not come back closed — the patcher returned nothing, failed, or
// disputed it. A later review that simply did not mention one of THOSE has not closed
// it; only a final-review finding whose `re_raises` names it supersedes it (then the
// newer entry stands and the old one is dropped). A patch reported fixed is closed on
// the patcher's word plus the re-review's silence — the re-review reads every patch
// diff and is told to re-raise what is not genuinely closed; that is a deliberate
// trade, not an oversight. With no final review at all, nothing is treated as closed.
function collectForOrchestrator(openFindings, rounds, hasFinalReview) {
  const out = []
  const seen = new Set()
  const superseded = new Set()
  const add = (f, source) => {
    if (!f || !f.id || seen.has(f.id) || superseded.has(f.id)) return
    seen.add(f.id)
    out.push({ ...f, source })
  }
  for (const f of openFindings || []) {
    if (f && f.re_raises) superseded.add(String(f.re_raises))
    add(f, 'final review')
  }
  for (const r of rounds || []) {
    for (const p of r.patched || []) {
      const f = p && p.finding
      if (!f) continue
      const status = p.patch ? p.patch.status : null
      if (!hasFinalReview) add(f, 'patched in round ' + r.round + ', but there was no final review to confirm it closed')
      else if (!p.patch) add(f, 'no patch: the patcher returned nothing in round ' + r.round)
      else if (status === 'disputed') add(f, 'disputed by the patcher in round ' + r.round + ' — judge the evidence: ' + String(p.patch.notes || '').slice(0, 300))
      else if (status !== 'fixed') add(f, 'patch ' + status + ' in round ' + r.round)
    }
    for (const f of r.handed_off || []) add(f, 'handed off in round ' + r.round + ' (below the auto-patch severity)')
    for (const f of r.deferred || []) add(f, 'deferred in round ' + r.round + ' (past the per-round cap)')
  }
  return out.sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
}

// `clean`, `diff_reviewed`, `executed` and `findings` are independent fields in the
// schema, and a reviewer can return any combination. The engine derives clean from
// the others: a review is clean only if the diff was read, nothing was found AND —
// where the repo has a check command — the reviewer ran it. The adversary is the only
// lane that executes anything after the implementers' own self-reported runs, so a
// read-only review cannot be clean there. The reviewer's own boolean is kept as
// `claimed_clean` so a contradiction is visible.
function judgeReview(rev, hasChecks) {
  if (!rev) return rev
  const findings = Array.isArray(rev.findings) ? rev.findings : []
  const executed = rev.executed === true
  const clean = rev.diff_reviewed === true && findings.length === 0 && (!hasChecks || executed)
  if (rev.clean === true && !clean) {
    log('WARNING: the reviewer said clean:true ' + (findings.length ? 'but listed ' + findings.length + ' finding(s)' : rev.diff_reviewed !== true ? 'without reading the diff' : 'without running the check') + ' — treated as NOT clean')
  }
  return { ...rev, findings, clean, executed, claimed_clean: rev.clean === true, dirty_paths: String(rev.dirty_paths || '').replace(/\s+$/, '') }
}

function looksLikePath(t) {
  return /^[\w./-]+\.md$/.test(t.trim()) && !/\s/.test(t.trim())
}

// Questions are namespaced by stage ("spec:Q1") so an answer given for the spec's
// pause is never mistaken for a plan question of the same local id, and so the
// apply-answers prompt for the spec stays byte-identical across a later resume.
// Two DIFFERENT questions (or findings) that arrive with the same local id — the spec
// writer's Q1 and the reviewer's Q1 — are both kept; the second is suffixed "-2". Only
// an item whose id AND text repeat is a duplicate and dropped.
function namespaced(stage, qs) {
  const seen = new Map()
  const out = []
  for (const q of qs || []) {
    if (!q || !q.id) continue
    const base = stage + ':' + String(q.id).replace(/^\w+:/, '')
    const text = String(q.question || q.claim || '')
    let id = base
    for (let n = 2; seen.has(id) && seen.get(id) !== text; n++) id = base + '-' + n
    if (seen.has(id)) continue
    seen.set(id, text)
    out.push({ ...q, id })
  }
  return out
}

// A commit (or sha256) other than the one before it; short and long forms of one are the same.
function changedSha(sha, prior) {
  const s = String(sha || '').trim()
  const p = String(prior || '').trim()
  return Boolean(s) && !(p && (s.startsWith(p) || p.startsWith(s)))
}

// A finding is folded in when the document changed, not when a reviewer says so. Every
// finding leaves at least a row in the fold-in record, so a review with findings must
// report a NEW commit (not the writer's, not the previous round's) whose `git show --stat`
// lists the document. A document that is not committed proves itself by its sha256 instead
// (`tracked` false): it must differ from the one before. Returns null when that holds, else
// what is missing.
function docEditUnproven(findingCount, sha, stat, docPath, priorSha, tracked) {
  if (!findingCount) return null
  const s = String(sha || '').trim()
  const p = String(priorSha || '').trim()
  if (!s) return tracked === false ? 'reported no sha256 of the document' : 'reported no commit'
  if (!changedSha(s, p)) {
    return tracked === false ? 'reported the document\'s previous sha256 (' + s.slice(0, 8) + '): the file did not change'
      : 'reported the previous commit on the document (' + s.slice(0, 8) + '), not a new one'
  }
  if (tracked === false) return null
  const base = String(docPath || '').split('/').pop()
  if (!base || !statListsDoc(stat, docPath)) return 'showed a `git show --stat` that does not list ' + docPath
  return null
}

// `git show --stat` wraps its path column to a terminal width and elides a long path from the
// LEFT with `...`, so a path this engine writes itself (`docs/specs/<yyyy-mm-dd>-<slug>.md`) can
// come back as `...-<slug>.md` — the basename's own date prefix gone. A literal `includes(base)`
// then fails on a fold-in that genuinely happened; on 2026-09-14 that stopped a run at
// `spec-review` twice, reviewer and editor lane alike, on a spec both had correctly committed.
// So compare the way git prints it: take each stat row's path cell, drop a leading `...`, and
// accept the row when the document's full path ends with what is left.
function statListsDoc(stat, docPath) {
  const full = String(docPath || '').trim()
  if (!full) return false
  const base = full.split('/').pop()
  const text = String(stat || '')
  if (text.includes(full) || text.includes(base)) return true
  for (const line of text.split('\n')) {
    // a diffstat row is ` <path> | <n> <+-/Bin>`; the rename form ` a => b` keeps its target last
    const bar = line.indexOf('|')
    if (bar < 0) continue
    let cell = line.slice(0, bar).trim()
    if (!cell) continue
    const arrow = cell.lastIndexOf('=>')
    if (arrow >= 0) cell = cell.slice(arrow + 2).trim().replace(/\}$/, '')
    if (!cell.startsWith('...')) continue
    const tail = cell.slice(3)
    if (tail && full.endsWith(tail)) return true
  }
  return false
}
