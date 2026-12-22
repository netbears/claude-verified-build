// ---------------------------------------------------------------------------
// Knobs. WAVE is the "up to 15 parallel agents" contract: work is chunked into
// waves of this size, so concurrency is bounded by the script and not only by
// the runtime cap (min(16, cpus-2)), which on a small box is the tighter of the two.
// ---------------------------------------------------------------------------
const input = typeof args === 'string' ? { task: args } : (args || {})
const TASK = String(input.task || '').trim()
if (!TASK) {
  throw new Error('build-verify-patch: no task. Pass args:{task:"..."} or a plain string.')
}
const TEST_CMD = String(input.testCmd || '').trim()
// The checkout this run works in, when that is not the folder the session is in. agent() takes
// no folder: a lane starts wherever the SESSION is at that moment, not where the run was
// launched. So a second run started from the same session shares its folder with the first, and
// a session that moves takes its lanes along (in 4 of 122 past runs some lanes started in
// another folder than the first ones). With `workdir` the folder stands in front of every
// lane's prompt (inWorkdir), Recon has to prove it is there before anything is designed, and
// the defect hunt looks for commits that went astray. Without it no prompt mentions a folder.
const WORKDIR = workdirArg(input.workdir)
if (WORKDIR) log('workdir: ' + WORKDIR)
const WAVE = Number(input.wave) > 0 ? Math.min(Number(input.wave), 16) : 15
// 2026-09-11: default 1, was 2. Measured over six runs (25h of wall clock, ~2.3B cached
// tokens): the patch rounds were 46% of the time and 51% of the tokens, and the SECOND
// round's net effect was ~zero every time — it closed 4/2/5 findings and the re-review
// found 5/2/2 new ones, three of them introduced by the patches themselves. The
// leftovers are cheaper and safer for the orchestrator to patch by hand.
const MAX_ROUNDS = Number.isInteger(input.maxRounds) ? Math.max(0, Math.min(input.maxRounds, 4)) : 1
// Only findings at or above this severity are auto-patched; the rest are handed back
// in `open_findings` (and per round in `handed_off`). Minor findings were ~40% of what
// got patched and the place patchers most often drifted into inventing things.
const PATCH_SEVERITY = ['critical', 'major', 'minor'].includes(input.patchSeverity) ? input.patchSeverity : 'major'
// Where the run starts. 'idea': task is a paragraph, a prompt, a test, an idea — the engine
// writes the spec and the plan itself. 'spec': task is (or names the path of) a finished spec —
// skip straight to the plan. 'plan': task is (or names) a finished, reviewed plan — slice it.
// 'slices': the orchestrator hands the engine finished slices in args.slices (the
// /verified-build-small skill) — no documents, and no slicer when slices are given.
const FROM = ['idea', 'spec', 'plan', 'slices'].includes(input.from) ? input.from : 'idea'
// Adversarial review rounds on each document the engine writes (0 = write, do not review).
const DOC_ROUNDS = Number.isInteger(input.docRounds) ? Math.max(0, Math.min(input.docRounds, 2)) : 1
// Where the documents go; Recon reports the repo's own convention when it has one, and these
// override it. Empty means "use the repo's convention, else docs/specs and docs/plans".
const SPEC_DIR_IN = String(input.specDir || '').trim()
const PLANS_DIR_IN = String(input.plansDir || '').trim()
// Optional: a finished spec or plan path when FROM is 'spec' or 'plan' and the task text is
// not itself the path.
const SPEC_PATH_IN = String(input.spec || '').trim()
const PLAN_PATH_IN = String(input.plan || '').trim()
// Owner questions. A spec or plan writer that meets a decision the owner should make —
// money, risk, data, ownership, a reversal of something that exists, or a choice careful
// colleagues would make differently — records it as a QUESTION with options and a
// recommendation instead of deciding. If any such question is unanswered when its stage
// ends, the run RETURNS EARLY ({paused:true, questions:[…]}) so the orchestrator can ask
// the user, then relaunches with resumeFromRunId and args.answers; every agent before the
// pause replays from cache because no prompt before it mentions the answers.
// pauseForOwner:false restores the fully autonomous run: the recommended option stands.
// The cost gate. Before the first implementer runs, the engine computes what the rest of
// the run would cost at Anthropic's first-party API list prices (a non-subscription
// licence) from a measured per-agent token profile, and RETURNS EARLY with
// it unless approveEstimate:true was passed (or maxUsd covers the expected figure). The
// orchestrator shows it to the user and resumes the same run; everything before the gate
// replays from cache. Subscription users are not billed per token — the figure is what
// the run would cost at list prices, which is still the honest measure of its size.
const APPROVE_ESTIMATE = input.approveEstimate === true
const MAX_USD = Number(input.maxUsd) > 0 ? Number(input.maxUsd) : null
// USD per million tokens, Anthropic first-party API list prices (read 2026-12-22):
// input / output / cache read / cache write (5-minute, 1.25x input). Cache reads are no
// longer a flat 0.1x of input: Opus is exactly 2x Sonnet on every meter, and Fable reads
// its cache at the Opus rate, so what a stronger model costs is mostly its output.
// Override with args.prices = { sonnet: {...}, opus: {...}, fable: {...} } when the
// list changes; an override is merged PER FIELD, so `{sonnet: {in: 3}}` changes one
// number and keeps the rest — replacing the whole row used to turn every cost into
// null, and a null total passed any maxUsd.
const DEFAULT_PRICES = {
  sonnet: { in: 2, out: 10, cache_read: 0.10, cache_write: 2.50 },
  opus: { in: 4, out: 20, cache_read: 0.20, cache_write: 5.00 },
  fable: { in: 8, out: 40, cache_read: 0.20, cache_write: 10.00 },
}
const PRICES = mergePrices(DEFAULT_PRICES, input.prices)
const PAUSE_FOR_OWNER = input.pauseForOwner !== false
// Sorted by id: the prompt that records the owner's answers embeds them, and a resume
// replays an agent only while its prompt is byte-identical — the order the orchestrator
// happened to pass them in must not decide whether the author runs again.
const ANSWERS = parseAnswers(input.answers)
const MAX_SLICES = Number(input.maxSlices) > 0 ? Math.min(Number(input.maxSlices), 20) : 15
// from:'slices' — the orchestrator (Opus, with the repo already in its context) hands the
// engine finished slices and the slicer lane is skipped; a separate slicer would be the same
// model paid again to rediscover cold what the orchestrator already knows. Without them the
// slicer cuts the task as it does for from:'plan'. Checked HERE, before the probe: a malformed
// slice is an argument error, not something to discover after Recon has been paid for.
const SLICES_IN = FROM === 'slices' && input.slices != null ? input.slices : null
if (SLICES_IN !== null) {
  const sliceErrors = sliceArgErrors(SLICES_IN, MAX_SLICES)
  if (sliceErrors.length) throw new Error('build-verify-patch: args.slices — ' + sliceErrors.join('; '))
}
if (FROM !== 'slices' && input.slices != null) log('ignoring args.slices: slices are read only when from:"slices"')
// What the orchestrator wants every implementer to know (patchers get only the brief, as
// in every mode), and the brief implementers and patchers get instead of the full task.
// Both optional; both read only under from:'slices', with or without the orchestrator's
// slices — when the slicer runs, the orchestrator's context is put ahead of the slicer's.
const SHARED_CONTEXT_IN = String(input.sharedContext || '').trim()
const TASK_SUMMARY_IN = String(input.taskSummary || '').trim()
if (FROM !== 'slices' && (SHARED_CONTEXT_IN || TASK_SUMMARY_IN)) log('ignoring args.sharedContext / args.taskSummary: read only when from:"slices"')
const MAX_PATCH_PER_ROUND = 15
// One patcher takes every finding of a group that shares a file, up to this many.
const MAX_FINDINGS_PER_PATCHER = 5
// The two tiers every run uses. LIGHT does the mechanical lanes (recon, the plan index)
// and the routine slices; JUDGE is what the thinking lanes start from.
const LIGHT = 'sonnet'
const JUDGE = 'opus'
// A value the engine does not know is refused OUT LOUD and the default stands: a typo
// silently meaning "the default" is how a run gets reported as having been reviewed by
// a model that never saw it.
const MODEL_ALIASES = ['sonnet', 'opus', 'fable']
function pickModel(raw, dflt, what, extra) {
  const m = String(raw == null ? '' : raw).trim().toLowerCase()
  if (!m) return dflt
  if (MODEL_ALIASES.includes(m) || (extra || []).includes(m)) return m
  log('ignoring ' + what + ':"' + m + '" — not one of ' + [...(extra || []), ...MODEL_ALIASES].join(' / ') + '; that lane stays on ' + dflt)
  return dflt
}
// Pins. Every lane's model is 'auto' unless the caller names one: src/05-auto.js then picks
// it from what the agents say about the work. A pin holds for its lanes in the whole run.
// docWriter: the spec and the plan writer. docJudge: both document reviewers, the editor
// sent after one, and the author that records the owner's answers. coder: every implementer
// and patcher. codeJudge: every review of the diff.
const DOC_WRITER = pickModel(input.docWriter, 'auto', 'docWriter', ['auto'])
const DOC_JUDGE = pickModel(input.docJudge, 'auto', 'docJudge', ['auto'])
const CODER = pickModel(input.coder, 'auto', 'coder', ['auto'])
const CODE_JUDGE = pickModel(input.codeJudge, 'auto', 'codeJudge', ['auto'])
// One effort for every lane, or null: each lane's own. (The probe and the plan index are
// on low either way.)
const EFFORT_PIN = ['low', 'medium', 'high', 'xhigh', 'max'].includes(input.effort) ? input.effort : null
if (input.effort != null && input.effort !== 'auto' && !EFFORT_PIN) log('ignoring effort:' + JSON.stringify(input.effort) + ' — not one of low / medium / high / xhigh / max / auto')
// What a mistake in this run would cost, when the caller already knows: low, normal, high.
const STAKES_PIN = ['low', 'normal', 'high'].includes(input.stakes) ? input.stakes : null
if (input.stakes != null && input.stakes !== 'auto' && !STAKES_PIN) log('ignoring stakes:' + JSON.stringify(input.stakes) + ' — not one of low / normal / high / auto')
// How many agents make the first review: 2 = one traces every requirement to code and a
// test, the other hunts defects and runs the check, in parallel. 1 = one agent does both.
// null = lensesFor() decides once the slices are known.
const LENSES_PIN = [1, 2].includes(Number(input.reviewLenses)) ? Number(input.reviewLenses) : null
// What the plan holds. 'contract' (default): requirements, interfaces, behaviours, tests
// by name, wiring; no code bodies. 'code': the superpowers plan with complete code, what
// every run before v2.0.0 did. Measured over 77 plans: the code in a plan was 1.2 to 1.4
// times the size of the diff that was finally merged, written serially by one agent in a
// median 50 minutes, and plan plus plan review were 57% of all spend.
const PLAN_STYLE = input.planStyle === 'code' ? 'code' : 'contract'
// Where the engine's own documents live: true = committed in the repo, false = in a
// self-ignoring `.verified-build/` folder, never committed. Unset: Recon decides from the
// repo (a public repo, or one whose tests refuse tracked plans, must not get them).
const TRACK_DOCS_IN = typeof input.trackDocs === 'boolean' ? input.trackDocs : null
// The agent type every lane runs as: a worker with the handful of tools the lanes use. The
// default workflow agent starts with about 47,000 tokens of tool, skill and connector
// listings, which every turn re-reads (18% of all spend over 117 runs); this one starts
// with about half of that and still gets the repo's CLAUDE.md. '' or false = the
// default agent. A type that is not installed stops the run at the probe with a message
// that says so. It is never swapped silently: a resume replays only up to the first call
// that failed, so a swallowed failure at the probe would make every resume pay for the
// documents again.
const AGENT_TYPE = input.agentType === false ? '' : String(input.agentType == null ? 'verified-build-worker' : input.agentType).trim()
// The models the front of the run is certain to use, in a stable order: what the probe
// phase checks. Fable gets a probe of its own the moment auto wants it, or at the cost gate
// when the caller named it for the code (fableLost): a pin added at that gate must not put a
// new call at the front of the run, because a resume replays only the unchanged start.
const PRIMARY_MODELS = [...new Set([LIGHT, JUDGE, DOC_WRITER, DOC_JUDGE])].filter((m) => m !== 'auto')
// One trivial call per primary model before anything is spent. On an API-key (non-
// subscription) account a model alias may be disabled for the organisation, and the
// engine would otherwise discover that fifteen agents deep as a wall of nulls.
const PROBE_MODELS = input.probeModels !== false
// A task that is only a path (from:'spec' or 'plan') must be READ, not quoted: a
// verifier handed "OVERALL TASK: docs/specs/x.md" and nothing else has no bar to hold
// the work to.
const TASK_TEXT = looksLikePath(TASK)
  ? 'The task is the document at `' + TASK.trim() + '`. Read it whole before anything else; it is the bar the work must clear.'
  : TASK
// Safety gates. Both default ON: several agents commit concurrently into the
// session's working directory, so a dirty tree or a shared trunk is a real
// hazard rather than a style preference. Callers who know better can opt out.
const ALLOW_DIRTY = input.allowDirty === true
const ALLOW_TRUNK = input.allowTrunk === true

// Fallback tiers. agent() returns null when a subagent dies on a terminal API
// error after the runtime's own retries (a 529 Overloaded storm, typically), and
// an adversary that returned null is a diff nobody reviewed. One retry on the other
// tier turns a one-model outage into a slower run instead of an unverified one.
// 2026-09-03: Opus was overloaded for ~90 minutes, every judge lane returned null,
// and the run reported ok:true with zero verification. This is the fix.
// Caveat: agent() also returns null when the user skips an agent mid-run, and the
// two are indistinguishable here, so a skipped agent gets one fallback attempt.
// Pass fallback:false to disable; judgeFallback / coderFallback change the tiers.
const FALLBACK = input.fallback !== false
const CODER_FALLBACK = String(input.coderFallback || 'opus')
const JUDGE_FALLBACK = String(input.judgeFallback || 'fable')
