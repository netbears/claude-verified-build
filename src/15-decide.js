// ---------------------------------------------------------------------------
// What THIS run decided: its stakes, and the one function every lane asks for its model
// and effort. The tables and the rules behind them are in src/05-auto.js.
// ---------------------------------------------------------------------------
const AUTO = input.auto !== false
// The strongest model auto may pick by itself. A model the caller names is not limited by it.
const MAX_MODEL = ['opus', 'fable'].includes(input.maxModel) ? input.maxModel : 'fable'
if (input.maxModel != null && MAX_MODEL !== input.maxModel) log('ignoring maxModel:' + JSON.stringify(input.maxModel) + ' — only "opus" or "fable"')

if (!AUTO && (STAKES_PIN || input.maxModel != null)) log('ignoring stakes and maxModel: auto is off, so nothing reads them')

// The caller's word on the stakes is final; without it Recon rates them and every later
// agent that reads more may raise them.
const stakes = { level: STAKES_PIN || 'normal', by: STAKES_PIN ? 'the caller' : '', why: '', raised: [] }

function rateStakes(level, why, by) {
  if (!AUTO || !STAKES.includes(level)) return
  const said = { level: level, by: by, why: String(why || '').trim() }
  if (STAKES_PIN) {
    if (level !== STAKES_PIN) log('stakes stay ' + STAKES_PIN + ' (the caller\'s word); ' + by + ' would say ' + level + ': ' + said.why)
    return
  }
  if (stakes.by && higher(STAKES, stakes.level, level) === stakes.level) return
  if (stakes.by) stakes.raised.push({ from: stakes.level, to: level, by: by, why: said.why })
  Object.assign(stakes, said)
  log('stakes: ' + level + ' (' + by + (said.why ? ': ' + said.why : '') + ')')
}

const PIN_OF = { implement: CODER, patch: CODER, doc_write: DOC_WRITER, doc_review: DOC_JUDGE, doc_edit: DOC_JUDGE, trace: CODE_JUDGE, hunt: CODE_JUDGE }

// The one place a lane gets its model and effort from. `key` is the slice's level for
// implement, 'critical' when critical code is involved in a review or a patch, and the
// run's stakes otherwise.
function settingFor(job, key) {
  const pinned = PIN_OF[job] && PIN_OF[job] !== 'auto' ? PIN_OF[job] : null
  const k = key || stakes.level
  const row = AUTO ? AUTO_TABLE[job][k] : fixedSetting(job, k)
  return settle(row, { model: pinned, effort: EFFORT_PIN, ceiling: MAX_MODEL })
}

// The hunt and the re-review: the stakes decide first, then whether anything critical is
// in the diff.
function huntKey(levels) {
  return stakes.level === 'high' ? 'high' : levels.includes('critical') ? 'critical' : stakes.level
}

// The next level up whose setting differs from this one's, or null when the pins leave
// nothing stronger: under effort:'high' a standard and a critical slice run alike, and only
// the model past critical is a step.
function strongerThan(level) {
  const now = settingFor('implement', level)
  let up = level
  while (up !== 'beyond') {
    up = nextLevel(up)
    const set = settingFor('implement', up)
    if (set.model !== now.model || set.effort !== now.effort) return { level: up, ...set }
  }
  return null
}

// Slices handed back by their first agent: { slice, from, to, model, effort, why }.
const escalations = []

// What every early return and the final result say about the choices made. Safe to call at
// any stage: before the slices exist it reports the stakes alone.
function autoReport(slices) {
  const pinned = {}
  for (const [k, v] of Object.entries({ docWriter: DOC_WRITER, docJudge: DOC_JUDGE, coder: CODER, codeJudge: CODE_JUDGE })) if (v !== 'auto') pinned[k] = v
  if (EFFORT_PIN) pinned.effort = EFFORT_PIN
  if (STAKES_PIN) pinned.stakes = STAKES_PIN
  if (LENSES_PIN) pinned.reviewLenses = LENSES_PIN
  if (MAX_MODEL !== 'fable') pinned.maxModel = MAX_MODEL
  return {
    on: AUTO,
    stakes: { level: stakes.level, by: stakes.by || 'nobody rated them', why: stakes.why, raised: stakes.raised },
    slices: (slices || []).map((s) => {
      const up = escalations.find((e) => e.slice === s.id)
      return { id: s.id, title: s.title, level: levelOf(s.risk), why: s.risk_why || '', ...settingFor('implement', levelOf(s.risk)),
        ...(s.raised_because ? { rated: s.rated, raised_because: s.raised_because } : {}),
        ...(up ? { handed_back: up } : {}) }
    }),
    pinned: pinned,
    // Every lane that ran, in order, with the model and effort its answer came from.
    lanes: laneTimings.map((t) => t.label + ': ' + t.model + '/' + t.effort + (t.fallback_from ? ' (fallback from ' + t.fallback_from + ')' : '')),
  }
}
