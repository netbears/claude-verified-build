// ---------------------------------------------------------------------------
// Auto-decide. Nobody has to choose models or effort before a run: the agents that know
// the work RATE it (how hard each slice is, what a mistake in the run would cost), and
// the tables below turn a rating into a model and an effort. Agents never name a model
// themselves. That keeps every choice the same on a resume (a changed option is a changed
// call, and a changed call is paid again), testable, and correctable in one place.
//
// What the ratings are worth, measured blind on 681 past slices from their text alone:
// 0.02 / 0.12 / 0.20 / 0.61 serious findings per slice at the first review for routine /
// standard / hard / critical. File counts, directories and topic words predicted next to
// nothing. A plan review that raised 3 or more major findings on a task: 0.95 per slice.
// The stakes of 107 past runs, rated blind by Sonnet from the task text with the words of
// STAKES_ITEM: 7 low, 63 normal, 37 high; 1.0 / 1.1 / 2.05 serious findings per run.
//
// Three rules hold everywhere below:
//   - a rating only ever goes UP after the first one: too low costs a review round, too
//     high costs tokens;
//   - auto changes who does a job and how hard they think, never whether a check happens,
//     and no reviewer ever runs below `high`;
//   - an argument the caller passed wins over the table.
// ---------------------------------------------------------------------------
const LEVELS = ['routine', 'standard', 'hard', 'critical']

const STAKES = ['low', 'normal', 'high']

const AUTO_TABLE = {
  // Who writes a slice, by its level. `beyond` is one step past critical: a slice its first
  // agent handed back.
  implement: { routine: ['sonnet', 'medium'], standard: ['opus', 'medium'], hard: ['opus', 'high'], critical: ['opus', 'xhigh'], beyond: ['fable', 'high'] },
  // The document lanes, by the stakes of the run. Slices whose documents Opus wrote and
  // Fable reviewed had a third of the defects of slices at the same level whose documents
  // Sonnet wrote and Opus reviewed (0.10 and 0.29 each, 46 and 23 runs); the writer changed
  // too, so the reviewer's own share is not known. It doubles what a review costs.
  doc_write: { low: ['opus', 'medium'], normal: ['opus', 'high'], high: ['opus', 'xhigh'] },
  doc_review: { low: ['opus', 'high'], normal: ['opus', 'high'], high: ['fable', 'high'] },
  doc_edit: { low: ['opus', 'medium'], normal: ['opus', 'high'], high: ['opus', 'high'] },
  slice: { low: ['opus', 'high'], normal: ['opus', 'high'], high: ['opus', 'high'] },
  // The review of the diff. Tracing requirements is reading; finding what breaks is where
  // a stronger reviewer finds more.
  trace: { low: ['opus', 'high'], normal: ['opus', 'high'], critical: ['opus', 'high'], high: ['opus', 'high'] },
  hunt: { low: ['opus', 'high'], normal: ['opus', 'high'], critical: ['opus', 'xhigh'], high: ['fable', 'high'] },
  patch: { normal: ['opus', 'high'], critical: ['opus', 'xhigh'] },
}

// auto:false is v2.0.0: routine slices on Sonnet, everything else on Opus, all at one effort.
function fixedSetting(job, key) {
  return [job === 'implement' && key === 'routine' ? 'sonnet' : 'opus', 'high']
}

// One row of the table, with the caller's pins applied. A stronger model that is not
// allowed is made up for with effort; Fable starts at high and gains little above it.
function settle(row, pin) {
  const p = pin || {}
  let [model, effort] = row
  const allowed = p.model ? p.model : p.ceiling === 'opus' && model === 'fable' ? 'opus' : model
  if (model === 'fable' && allowed !== 'fable') effort = 'xhigh'
  if (model !== 'fable' && allowed === 'fable' && effort === 'xhigh') effort = 'high'
  return { model: allowed, effort: p.effort || effort }
}

// A slice that declares no level, or one nobody knows, is hard.
function levelOf(risk) {
  return LEVELS.includes(risk) ? risk : 'hard'
}

function higher(order, a, b) {
  return order.indexOf(b) > order.indexOf(a) ? b : a
}

function raisedBy(level, steps) {
  return LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(levelOf(level)) + steps)]
}

// How many critical or major findings the plan's reviews folded in per task number.
function findingsPerTask(reviews) {
  const out = {}
  for (const r of reviews || []) {
    for (const f of (r && r.review && r.review.findings) || []) {
      if (f.disposition === 'withdrawn' || (f.severity !== 'critical' && f.severity !== 'major')) continue
      for (const n of new Set((Array.isArray(f.tasks) ? f.tasks : []).map(Number))) out[n] = (out[n] || 0) + 1
    }
  }
  return out
}

// The writer's own entry for a task of the reviewed plan: by title, because a review can put
// a task in front of the others; by number when the title was only reworded. null = a task
// the review added.
function writerTaskOf(task, before, now) {
  const name = (t) => String((t && t.title) || '').trim().toLowerCase()
  const same = (before || []).find((w) => name(w) && name(w) === name(task))
  if (same) return same
  const at = (before || []).find((w) => Number(w.n) === Number(task.n))
  return at && !(now || []).some((t) => name(t) === name(at)) ? at : null
}

// The level a plan task is built at. `writer` is what the plan writer said, `now` what the
// plan says after its review. The review's findings raise the WRITER's level, so a reviewer
// who raised the rating for the same reason is not counted twice.
function taskLevel(writer, now, hits) {
  const steps = hits >= 3 ? 2 : hits >= 1 ? 1 : 0
  const rated = levelOf(writer)
  const level = higher(LEVELS, higher(LEVELS, rated, levelOf(now)), raisedBy(rated, steps))
  const why = []
  if (level !== rated) {
    if (steps && raisedBy(rated, steps) === level) why.push('the plan review found ' + hits + ' serious problem(s) in this task')
    if (levelOf(now) === level) why.push('the plan reviewer raised it')
  }
  return { level, rated, raised_because: why.join('; ') }
}

// How many agents make the first review. One agent asks both questions when the build is
// small and little is at stake; two ask one each as soon as something is.
function lensesFor(from, stakes, levels) {
  const critical = levels.includes('critical')
  if (from === 'slices') return stakes === 'high' || critical ? 2 : 1
  return stakes === 'low' && levels.length <= 2 && !critical ? 1 : 2
}

// Did the implementer hand the slice back because it is harder than its level? `failed`
// with no reason counts: an agent that got nowhere and cannot say why was out of its depth.
// A slice waiting for a decision, or blocked by something outside it, stays where it is: a
// stronger agent would only guess better.
function handedBack(impl) {
  const r = ((impl && impl.slice_results) || [])[0]
  if (!r || r.status === 'done') return null
  if (r.blocked_by === 'too_hard' || (r.status === 'failed' && !r.blocked_by)) return r
  return null
}

// Where a handed-back slice goes: one level up, and never below hard.
function nextLevel(level) {
  const i = LEVELS.indexOf(levelOf(level)) + 1
  return i >= LEVELS.length ? 'beyond' : higher(LEVELS, 'hard', LEVELS[i])
}
