// ---------------------------------------------------------------------------
// Lanes. Every agent call goes through callAgent: it never throws, records every
// failure in laneErrors, retries once on the fallback tier, and times the lane.
// wavesOne / runGroups schedule the implement and patch lanes in bounded waves.
// ---------------------------------------------------------------------------
// Every lane that fails or throws is recorded here and reported; nothing is silent.
const laneErrors = []
const fallbacksUsed = []
// Wall clock per lane, in seconds, primary and fallback attempts summed. The six-run
// phase table in the skill was reconstructed from transcripts by hand; this makes the
// next run report it, so the question "which stage is slow" has an answer in the result.
const laneTimings = []
// What ran so far, as the estimate counts it: the profile row, the model and the effort.
const spentLanes = []
// The Workflow runtime forbids the wall clock in a script (a script must replay identically
// on resume) and since 2026-09-12 rejects the script text statically before it runs. The
// monotonic clock is the one it leaves; where the sandbox has none, a lane's seconds are
// null, timingByPhase skips them, and the run is otherwise unaffected.
function clock() {
  try { return (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : null } catch (e) { return null }
}
const RUN_T0 = clock()
function elapsed(t0) { const n = clock(); return (n == null || t0 == null) ? null : Math.round((n - t0) / 1000) }

// A lane's fallback is keyed on the MODEL it ran on, not on its role: the two pinned
// tiers keep their overridable answers, and anything else steps to the next tier up (and
// back down from the top). Until v1.7.0 this returned null for any third model, so a
// document lane moved onto Fable by docJudge would have had NO fallback — and a document
// reviewer lost to a 529 storm stops the run at stage:'spec-review' with nothing built.
const NEXT_TIER = { sonnet: 'opus', opus: 'fable', fable: 'opus' }
function fallbackFor(model) {
  if (model === LIGHT) return CODER_FALLBACK
  if (model === JUDGE) return JUDGE_FALLBACK
  return NEXT_TIER[model] || null
}

// Every agent call carries the worker type, the probe included, so the first call of the
// run is also the one that finds out whether the type is installed.
function typed(opts) {
  return AGENT_TYPE ? { ...opts, agentType: AGENT_TYPE } : opts
}

// A run with a `workdir` tells every lane where it works, before anything else. The rules are
// what a lane gets wrong when its shell starts in one checkout and its job is in another, and
// what two builds on one machine can take from each other. The repo's own instructions are
// named because an agent is given those of the session's folder, not of this one.
function inWorkdir(prompt) {
  if (!WORKDIR) return prompt
  const cd = 'cd ' + shellWord(WORKDIR) + ' && '
  return [
    'WHERE YOU WORK, before anything else. This run works in ' + WORKDIR + ' and nowhere else: a checkout of its own, on its own',
    'branch. You do NOT start there. Your shell starts in another folder, and another build may be at work in that one.',
    '- Begin EVERY Bash and Monitor command with `' + cd + '`, also when the one before it did: each command starts in that',
    '  other folder again, and one without the `cd` runs in somebody else\'s build.',
    '- Give Read, Edit, Write, Grep and Glob absolute paths under ' + WORKDIR + '.',
    '- Below, "this directory", "this checkout", "this repo", "the tree" and every relative path mean ' + WORKDIR + '.',
    '- You may read a file elsewhere when your job names it. Never edit, commit, or run a check anywhere else.',
    '- The project instructions you were started with belong to the folder you started in. The ones that bind you are',
    '  CLAUDE.md and AGENTS.md in ' + WORKDIR + ': read those that exist, unless this repo\'s are in your context already.',
    '- Other builds share this machine, and may share this repo\'s history. Put temporary files in a folder from `mktemp -d`,',
    '  start servers on a free port, stop only processes you started and by their id, and leave every other checkout and',
    '  branch alone. The stash is one list for all checkouts of a repo: do not use it.',
    '',
    prompt,
  ].join('\n')
}

// Never throws. agent() returns null on a terminal API error or a skip, but it THROWS
// once the turn's token budget is exhausted (and on a few runtime errors); inside
// parallel() a throw silently turned a whole implement group into null, and at top
// level it aborted the run with no report. Every failure now lands in laneErrors and
// the lane returns null, which every caller already handles.
// `row` is the lane's row in the token profile; it is the engine's own and never reaches
// agent().
async function callAgent(prompt, opts) {
  const t0 = clock()
  const { row, ...o } = opts || {}
  // What the answer came from: the fallback, when that is what answered.
  const ran = { model: o.model || null, effort: o.effort || null }
  try { return await callAgentInner(prompt, o, ran) }
  finally {
    const secs = elapsed(t0)
    if (row) spentLanes.push({ row: row, model: ran.model, effort: ran.effort })
    laneTimings.push({ label: o.label || 'agent', phase: o.phase || null, ...ran, seconds: secs })
    log((o.label || 'agent') + ' [' + (ran.model || '?') + '/' + (ran.effort || '?') + ']: ' + (secs == null ? '?' : secs + 's') + ' (run at +' + (elapsed(RUN_T0) == null ? '?' : elapsed(RUN_T0) + 's') + ')')
  }
}

async function callAgentInner(task, opts, ran) {
  const prompt = inWorkdir(task)
  const o = typed(opts || {})
  const label = o.label || 'agent'
  let first = null
  let firstError = null
  try {
    first = await agent(prompt, o)
  } catch (e) {
    firstError = e
  }
  if (first !== null && first !== undefined) return first
  const why = firstError ? String(firstError.message || firstError).slice(0, 160) : 'returned nothing (terminal API error, or skipped)'
  laneErrors.push({ label: label, model: o.model || null, error: why })
  const fb = FALLBACK ? fallbackFor(o.model) : null
  if (!fb || fb === o.model) {
    log(label + ': ' + (o.model || 'default') + ' ' + why + ' - no fallback tier, lane lost')
    return null
  }
  log(label + ': ' + (o.model || 'default') + ' ' + why + ' - retrying once on ' + fb)
  fallbacksUsed.push({ label: label, primary: o.model || null, fallback: fb })
  // Auto makes up for a weaker model with effort here too, so the agent that takes over from
  // Fable is not a weaker one than the Opus agent before it.
  const again = AUTO && !EFFORT_PIN ? settle([o.model, o.effort], { model: fb }) : { model: fb, effort: o.effort }
  try {
    const second = await agent(prompt, { ...o, ...again, label: label + ':fb-' + fb })
    if (second === null || second === undefined) {
      laneErrors.push({ label: label + ':fb-' + fb, model: fb, error: 'returned nothing (terminal API error, or skipped)' })
      log(label + ': the fallback on ' + fb + ' returned nothing too - lane lost')
    } else {
      Object.assign(ran, again, { fallback_from: o.model + '/' + o.effort })
    }
    return second === undefined ? null : second
  } catch (e) {
    laneErrors.push({ label: label + ':fb-' + fb, model: fb, error: String(e.message || e).slice(0, 160) })
    log(label + ': the fallback on ' + fb + ' threw (' + String(e.message || e).slice(0, 120) + ') - lane lost')
    return null
  }
}

// The turn's token target ("+500k") is a hard ceiling: past it every agent() throws.
// Checked between phases so the run returns a report instead of a wall of lost lanes.
function budgetLeft(need) {
  return !(budget.total && budget.remaining() < need)
}
// Run items through ONE stage in waves of `size`, at most `size` agents live.
async function wavesOne(items, size, fn, what) {
  const out = []
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size)
    if (items.length > size) {
      log((what || 'wave') + ' ' + (Math.floor(i / size) + 1) + '/' + Math.ceil(items.length / size) +
        ' (' + chunk.length + ' item(s))')
    }
    const got = await parallel(chunk.map((it, j) => () => fn(it, i + j)))
    out.push(...got)
  }
  return out
}

// Groups run in waves of `size`; the exclusive ones (unknown footprint) run one at a
// time afterwards, with nothing else live. Used by the implement and patch phases.
async function runGroups(groups, size, fn, what) {
  const shared = groups.filter((g) => !g.exclusive)
  const exclusive = groups.filter((g) => g.exclusive)
  const out = await wavesOne(shared, size, fn, what)
  if (exclusive.length) {
    log(what + ': ' + exclusive.length + ' group(s) with an unknown footprint run one at a time, nothing else live')
    out.push(...await wavesOne(exclusive, 1, fn, what + ' (exclusive)'))
  }
  return out
}
