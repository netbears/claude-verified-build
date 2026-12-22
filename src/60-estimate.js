// ---------------------------------------------------------------------------
// Token profile per agent, in MILLIONS of tokens: cache reads, cache writes, output.
// Means over 1,848 agents of 117 runs on four repos (20 Nov to 22 Dec 2026), taken from
// each agent's transcript. Every one of those agents ran at effort high, as the default
// workflow agent, and read plans that held the code. So a line is `measured` only when its
// row names the model it runs on, its effort is high and its job did not change in v2.0.0;
// the rest are set from the closest lane that was measured. The worker agent's smaller
// start is in no row but the probe's, which makes the estimate high rather than low.
// ---------------------------------------------------------------------------
const CONTRACT = PLAN_STYLE === 'contract'
// What a document review takes depends on who does it: on the same specs Fable wrote more
// than twice what Opus did (27 and 7 reviews).
const SPEC_REVIEW_ROW = { cache: 9.7, write: 0.21, out: 0.053, on: ['opus', 'fable'], fable: { cache: 18.0, write: 0.36, out: 0.120 } }
const CODE_PLAN_REVIEW_ROW = { cache: 18.2, write: 0.42, out: 0.075, on: ['opus', 'fable'], fable: { cache: 23.4, write: 0.44, out: 0.119 } }
// Per slice: the 99 implementers that had no plan, and the 582 that had one with code. All
// of them were on Sonnet.
const IMPLEMENT_ROW = { ...(CONTRACT || FROM === 'slices' ? { cache: 3.3, write: 0.136, out: 0.027 } : { cache: 1.2, write: 0.111, out: 0.008 }), on: ['sonnet'] }
const PROFILE = {
  probe: { cache: 0, write: AGENT_TYPE ? 0.0233 : 0.047, out: 0.0001, on: ['sonnet', 'opus', 'fable'], any_effort: true },   // per model probed
  recon: { cache: 0.55, write: 0.085, out: 0.008, on: ['sonnet'] },
  spec: { cache: 9.1, write: 0.36, out: 0.097, on: ['opus'] },
  doc_review: SPEC_REVIEW_ROW,
  // A contract: the spec writer's row, its cache reads up by a third for the wider read.
  plan_doc: CONTRACT ? { cache: 12.0, write: 0.40, out: 0.100, on: [] } : { cache: 49.3, write: 0.91, out: 0.239, on: ['sonnet', 'opus'] },
  plan_review: CONTRACT ? { ...SPEC_REVIEW_ROW, on: [] } : CODE_PLAN_REVIEW_ROW,
  answers: { cache: 2.2, write: 0.145, out: 0.032, on: ['opus'] },
  plan_index: { cache: 0.12, write: 0.059, out: 0.002, on: ['sonnet'], any_effort: true },
  slice: { cache: 0.58, write: 0.096, out: 0.019, on: ['opus'] },
  implement: IMPLEMENT_ROW,
  review: { cache: 5.1, write: 0.20, out: 0.029, on: ['opus'] },   // per review pass
  patch: { cache: 1.1, write: 0.087, out: 0.012, on: [] },         // per patched finding; was one Sonnet agent each
}

// Tokens at an effort level against the same work at high. No run here was ever measured
// at another level: these are the middle of what Anthropic published for Opus 5, Fable 5
// and Fable 5.1 on 70 terminal tasks (medium 0.60 to 0.76 of high, xhigh 1.14 to 1.31).
const EFFORT_TOKENS = { low: 0.5, medium: 0.7, high: 1, xhigh: 1.25, max: 1.6 }

// What a slice costs against the average one, by its level: between the figures for the 681
// slices as rated from their text (0.57 / 0.76 / 0.97 / 1.82) and with the plan review's
// raises on top (0.67 / 0.72 / 0.93 / 1.43), since a run builds at the raised level.
const LEVEL_SIZE = { routine: 0.6, standard: 0.75, hard: 0.95, critical: 1.5 }

function priceOf(prices, model) {
  return prices[model] || prices.opus
}

// One line of the estimate: `lane` is { row, model, effort, n, size? }.
function lineCost(row, prices, lane) {
  const p = priceOf(prices, lane.model)
  const t = row[lane.model] && typeof row[lane.model] === 'object' ? row[lane.model] : row
  const k = lane.n * (lane.size || 1) * (row.any_effort ? 1 : EFFORT_TOKENS[lane.effort] || 1)
  const usd = k * (t.cache * p.cache_read + t.write * p.cache_write + t.out * p.out)
  return { agents: lane.n, model: lane.model, effort: lane.effort,
    measured: (row.on || []).includes(lane.model) && (row.any_effort === true || lane.effort === 'high'),
    cache_mtok: +(k * t.cache).toFixed(1), write_mtok: +(k * t.write).toFixed(2), out_mtok: +(k * t.out).toFixed(3),
    usd: +usd.toFixed(2) }
}

// Lanes of one row, model, effort and size become one line. A row that ran in two ways gets
// one line each, the second named with its model and effort.
function estimateRun(profile, prices, spent, ahead) {
  const lines = {}
  const total = { done: 0, ahead: 0 }
  let assumed = 0
  for (const [when, lanes] of [['done', spent], ['ahead', ahead]]) {
    const merged = new Map()
    for (const l of lanes || []) {
      if (!l || !profile[l.row] || !(l.n === undefined || l.n > 0)) continue
      const id = [l.row, l.name, l.model, l.effort, l.size].join('|')
      const at = merged.get(id)
      if (at) at.n += l.n || 1
      else merged.set(id, { ...l, n: l.n || 1 })
    }
    for (const l of merged.values()) {
      const line = lineCost(profile[l.row], prices, l)
      let key = when + ':' + (l.name || l.row)
      if (lines[key]) key += ' (' + l.model + '/' + l.effort + ')'
      lines[key] = line
      total[when] += line.usd
      if (!line.measured) assumed += line.usd
    }
  }
  return { lines, spent_usd: +total.done.toFixed(2), ahead_usd: +total.ahead.toFixed(2), assumed_usd: +assumed.toFixed(2) }
}
