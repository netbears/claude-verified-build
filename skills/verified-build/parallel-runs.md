# Several runs at once

For the session that starts the runs, with either skill. One run needs none of this.

The engine does one part itself. Pass `workdir` and that folder is put in front of every agent's
prompt, Recon has to prove it is standing there before anything is designed or built, and the
defect hunt looks for commits that went to another checkout. That is an instruction with checks
around it, not a sandbox. Everything below is yours, because no run knows about the others.

## Is a second run worth it?

One feature is one run: a run already builds up to fifteen slices at a time, and a second one pays
again for its own recon, plan and reviews.

Run side by side when the pieces are independent: different repos, or specs of one repo whose files
hardly overlap. Do not when:

- **One needs what the other is still deciding.** Write the interface down, word for word, in both
  tasks first; if you cannot yet, run the first one first.
- **They change the same files.** The merge costs more than the wait.
- **The profile runs local models** that answer one request at a time.

Two or three at once is the practical limit. The check command fills the machine first, then your
own attention: every run comes back with questions, an estimate and leftovers.

## Before the first launch

1. **One worktree and one branch per run**, made with
   `git worktree add <path> -b <branch> <base>`. Never two runs in one checkout, and leave the main
   checkout out of it. Put worktrees beside the repo or in a folder it ignores; inside it, linters,
   test discovery and globs find them. Do not use `EnterWorktree` for this: it moves the session,
   and a session that entered a worktree is refused writes to the main checkout, its agents too.
2. **Make each one work.** A worktree is a bare checkout: install its dependencies there (a linked
   `node_modules` or virtualenv is shared, and one run's install empties it under the other), copy
   the ignored files it needs, such as `.env`, and run its check once. It has to pass before the launch, and
   the tree has to be clean: commit the spec a run starts from.
3. **Give each its own resources.** Ports, databases, container project names, fixed temp paths,
   test accounts. Set them in `testCmd`: `DB_NAME=app_b PORT=8102 make check-fast`. What cannot be
   split has to queue: `flock /tmp/app-db.lock <check>`. Otherwise the runs fail each other's
   checks, and the agents go looking for a defect that is not there.
4. **Share out what both would claim.** A version number, the top changelog entry, the next
   migration number, rule or error ids, a lockfile, generated files, recorded counts. Give each
   run its value in its `task`, or keep it out of both and do it yourself after the merge.
5. **Tell each run about the others**, in its `task`: what the other one builds, which files and
   interfaces are the other's and not to be touched, and the interface they meet at. The reviewers
   then hold it to that.
6. **Choose where the session stands**, and leave it there: a folder no run works in, best one that
   is not a git repository, such as the parent of the worktrees. An agent that forgets its folder
   then gets an error instead of committing into another build. The worktrees must lie inside the
   session's working directories (`/add-dir` for the others), or edits stop at a permission
   prompt nobody is watching for.

**What does not follow `workdir`:** project settings, permission rules and hooks come from the
folder the session was started in, and a hook that looks at its `cwd` sees the session's folder.
The agents are told to read the `CLAUDE.md` and `AGENTS.md` of their own checkout, but a repo that relies
on its own hooks (a secret guard, files that must stay sealed) needs its own session: see the end.

## Launch

Pass `workdir` to **every** run that will have company, the first one included: the absolute path,
exactly as `git -C <path> rev-parse --show-toplevel` prints it.

```
Workflow({ name: 'build-verify-patch', args: { workdir: '/work/wt/app-export', task: '…', testCmd: 'DB_NAME=app_a make check-fast', wave: 8 } })
Workflow({ name: 'build-verify-patch', args: { workdir: '/work/wt/app-import', task: '…', testCmd: 'DB_NAME=app_b make check-fast', wave: 8 } })
```

- **`wave`** is per run, and so is the runtime's limit of 16 agents. Split the fifteen: about 8 each
  for two runs, 5 for three. Raise it if the machine stays idle.
- **Cost** is per run too: each has its own estimate and its own `maxUsd`. Tell the user the sum
  before the first launch. The runs also drain one usage limit together.
- **Keep a table in a file**, so it survives a compaction: run id, `workdir`, branch, base commit,
  script path, the exact args, state. A resume needs all of it.

**A run is already going without `workdir`?** Its agents start wherever the session stands at that
moment. Do not move the session until that run ends, and give `workdir` to the new ones only.

## While they run

- **Keep out of their worktrees**: no edit, commit, check or rebase there until that run is done.
- **Mind what the worktrees of one repo share.** Never `git stash` (one list for all of them), do
  not delete or move a run's branch, do not remove a worktree a run or the session stands in.
  Fetching is fine.
- **A pause belongs to one run.** The others go on. Read `workdir` in the result, name that build
  in the question to the user, and resume with that run's own script path, run id and args.
  `workdir` must be the same as before: another one changes every prompt, and the run is paid for
  again from the start.
- **An answer can concern both.** When it changes the interface the runs share, stop the other run
  before it implements the old one.
- **A token ceiling ("+500k") is one pot for the whole turn.** One run can stop because another
  spent it, and `output_tokens_actually_spent_this_turn` counts all of them, so do not hold it
  against one run's estimate.

## When they come back: one at a time

1. **Look for strays.** In every other checkout of the table, and where the session stands:
   `git status --porcelain` and `git log <base>..HEAD`. Anything a run did not report is a lane
   that worked in the wrong place.
2. **Close that run's leftovers in its own worktree**, as the skill says, and copy its
   `.verified-build/` documents out if it has any.
3. **Merge the first, then bring the next one up to date with it** and run the full check on the
   result. Passing alone proves nothing about the two together.
4. **Review the seam.** Each review saw one build; nobody has looked at both. Read what they have
   in common yourself: the files both touched, the interface, the values you shared out. When git
   reported a conflict, or either run was high-stakes, give the combined diff to one fresh
   `general-purpose` agent (`model:'opus'`, `effort:'xhigh'`) with that single question.
5. **Release and deploy one at a time.** Then `git worktree remove <path>`, for the ones you made.

## Or one session per worktree

Start `claude` in each worktree and launch there without `workdir`. Choose this when a repo needs its
own hooks or settings, or when the pieces have nothing to say to each other. One session with
`workdir` is better when the runs share an interface or a release, because one orchestrator sees
both. The rest of this page holds either way.
