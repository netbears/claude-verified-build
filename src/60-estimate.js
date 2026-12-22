// ---------------------------------------------------------------------------
// Token profile per agent, in MILLIONS of tokens: cache reads, cache writes, output.
// Means over 1,848 agents of 117 runs on four repos (20 Nov to 22 Dec 2026), taken from
// each agent's transcript. Every one of those agents ran as the default workflow agent
// and read plans that held the code, so: rows marked measured:false are lanes whose job
// changed in v2.0.0, set from the closest lane that was measured (named on the row), and
// the worker agent's smaller start is NOT in any row, which makes the estimate high
// rather than low.
// ---------------------------------------------------------------------------
const CONTRACT = PLAN_STYLE === 'contract'
// What a document review takes depends on who does it: on the same specs Fable wrote more
// than twice what Opus did (27 and 7 reviews).
const SPEC_REVIEW_TOKENS = DOC_JUDGE === 'fable' ? { cache: 18.0, write: 0.36, out: 0.120 } : { cache: 9.7, write: 0.21, out: 0.053 }
const CODE_PLAN_REVIEW_TOKENS = DOC_JUDGE === 'fable' ? { cache: 23.4, write: 0.44, out: 0.119 } : { cache: 18.2, write: 0.42, out: 0.075 }
// Per slice: the 99 implementers that had no plan, and the 582 that had one with code.
const IMPLEMENT_TOKENS = CONTRACT || FROM === 'slices' ? { cache: 3.3, write: 0.136, out: 0.027 } : { cache: 1.2, write: 0.111, out: 0.008 }
const PROFILE = {
  probe: { model: LIGHT, cache: 0, write: 0.047, out: 0.0001, measured: true },            // per model probed
  recon: { model: LIGHT, cache: 0.55, write: 0.085, out: 0.008, measured: true },
  spec: { model: DOC_WRITER, cache: 9.1, write: 0.36, out: 0.097, measured: true },
  doc_review: { model: DOC_JUDGE, ...SPEC_REVIEW_TOKENS, measured: true },
  // A contract: the spec writer's row, its cache reads up by a third for the wider read.
  plan_doc: { model: DOC_WRITER, ...(CONTRACT ? { cache: 12.0, write: 0.40, out: 0.100 } : { cache: 49.3, write: 0.91, out: 0.239 }), measured: !CONTRACT },
  plan_review: { model: DOC_JUDGE, ...(CONTRACT ? SPEC_REVIEW_TOKENS : CODE_PLAN_REVIEW_TOKENS), measured: !CONTRACT },
  answers: { model: DOC_JUDGE, cache: 2.2, write: 0.145, out: 0.032, measured: true },
  plan_index: { model: LIGHT, cache: 0.12, write: 0.059, out: 0.002, measured: true },
  slice: { model: JUDGE, cache: 0.58, write: 0.096, out: 0.019, measured: true },
  // Every measured implementer was on Sonnet, so the row on any other model is an assumption.
  implement_routine: { model: coderFor({ risk: 'routine' }), ...IMPLEMENT_TOKENS, measured: coderFor({ risk: 'routine' }) === LIGHT },
  implement_hard: { model: coderFor({ risk: 'hard' }), ...IMPLEMENT_TOKENS, measured: coderFor({ risk: 'hard' }) === LIGHT },
  review: { model: CODE_JUDGE, cache: 5.1, write: 0.20, out: 0.029, measured: CODE_JUDGE === JUDGE },   // per review pass
  patch: { model: PATCHER, cache: 1.1, write: 0.087, out: 0.012, measured: false },         // per patched finding; was one Sonnet agent each
}

function priceOf(prices, model) {
  return prices[model] || prices.opus
}

function lineCost(row, prices, n) {
  const p = priceOf(prices, row.model)
  const usd = n * (row.cache * p.cache_read + row.write * p.cache_write + row.out * p.out)
  return { agents: n, model: row.model, measured: row.measured,
    cache_mtok: +(n * row.cache).toFixed(1), write_mtok: +(n * row.write).toFixed(2), out_mtok: +(n * row.out).toFixed(3),
    usd: +usd.toFixed(2) }
}

function estimateRun(profile, prices, spent, ahead) {
  // spent / ahead: { <profile key>: count }. Returns the breakdown and the totals.
  const lines = {}
  let spentUsd = 0
  let aheadUsd = 0
  let assumed = 0
  for (const [k, n] of Object.entries(spent)) {
    if (!n || !profile[k]) continue
    const l = lineCost(profile[k], prices, n); lines['done:' + k] = l; spentUsd += l.usd; if (!l.measured) assumed += l.usd
  }
  for (const [k, n] of Object.entries(ahead)) {
    if (!n || !profile[k]) continue
    const l = lineCost(profile[k], prices, n); lines['ahead:' + k] = l; aheadUsd += l.usd; if (!l.measured) assumed += l.usd
  }
  return { lines, spent_usd: +spentUsd.toFixed(2), ahead_usd: +aheadUsd.toFixed(2), assumed_usd: +assumed.toFixed(2) }
}
