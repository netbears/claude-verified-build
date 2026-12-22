export const meta = {
  name: 'build-verify-patch',
  description: 'From an idea: Opus writes the spec, then a plan that is a contract (requirements, interfaces, behaviours, tests; no code), each adversarially reviewed and folded in; fresh implementers write the code once, hard slices on Opus and routine ones on Sonnet; two parallel reviews attack the diff, one per requirement and one for defects; one patch round closes critical/major findings',
  whenToUse: 'A multi-file feature, refactor, migration or non-trivial bugfix where you want the design pinned down, the code verified by an agent that did not write it, and attacked before you trust it. Works on any git repo in any language. Overkill for a one-line fix. With from:\'slices\' (the /verified-build-small skill) the orchestrator supplies the slices itself: no spec, no plan, no slicer — implement, review, patch, re-review.',
  phases: [
    { title: 'Probe', detail: 'one trivial call per primary model: is each of them enabled for this account, and is the slim worker agent installed?' },
    { title: 'Recon', detail: 'sonnet reads the repo: git state, ecosystem, how it verifies itself, where the idea lands, what the owner must decide first', model: 'sonnet' },
    { title: 'Spec', detail: 'opus (docWriter overrides) turns the idea into a spec with numbered requirements, from recon\'s map and the owner\'s answers', model: 'opus' },
    { title: 'Spec review', detail: 'opus (docJudge overrides) adversarially reviews the spec, then folds its own findings in', model: 'opus' },
    { title: 'Plan', detail: 'opus (docWriter overrides) writes the contract: a requirement ledger and one task per slice, with interfaces, behaviours and tests, no code bodies', model: 'opus' },
    { title: 'Plan review', detail: 'opus (docJudge overrides) adversarially reviews the contract against the spec and the tree, then folds its own findings in', model: 'opus' },
    { title: 'Slice', detail: 'the plan\'s tasks become slices without an agent; opus cuts them only when there is no plan the engine wrote', model: 'opus' },
    { title: 'Implement', detail: 'one fresh agent per slice: opus for a hard slice, sonnet for a routine one (coder overrides)' },
    { title: 'Review', detail: 'two parallel reviews of the combined diff: every requirement traced to code and test, and a defect hunt that re-runs the repo\'s check (codeJudge overrides the model)', model: 'opus' },
    { title: 'Patch', detail: 'one agent per group of findings that share a file fixes the critical/major ones; then one re-review of the whole diff (1 round by default)', model: 'opus' },
  ],
}
