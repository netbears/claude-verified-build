'use strict'
// The skills are the engine's only manual. An arg the engine reads and no skill documents is
// an arg nobody uses; one a skill documents and the engine does not read is a promise broken.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { SRC } = require('./load-helpers')

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8')
const FULL = read('skills', 'verified-build', 'SKILL.md')
const SMALL = read('skills', 'verified-build-small', 'SKILL.md')
const PARALLEL = read('skills', 'verified-build', 'parallel-runs.md')
// First cells of the argument table ("| `a` / `b` | default | meaning |").
function documented(md) {
  const start = md.indexOf('| arg | default | meaning |')
  assert.ok(start > 0, 'the skill has an argument table')
  const rows = md.slice(start).split('\n\n')[0].split('\n').slice(2)
  return new Set(rows.flatMap((r) => [...r.split('|')[1].matchAll(/`(\w+)`/g)].map((m) => m[1])))
}
const READ = new Set([...SRC.matchAll(/\binput\.(\w+)/g)].map((m) => m[1]))

test('every arg the engine reads is in a skill\'s argument table', () => {
  const known = new Set([...documented(FULL), ...documented(SMALL)])
  assert.deepEqual([...READ].filter((a) => !known.has(a)), [])
})

test('every arg a skill documents is one the engine reads', () => {
  for (const [name, md] of [['verified-build', FULL], ['verified-build-small', SMALL]]) {
    assert.deepEqual([...documented(md)].filter((a) => !READ.has(a)), [], name)
  }
})

test('no skill text contains a dollar sign before a digit: the loader would replace it with an argument', () => {
  for (const md of [FULL, SMALL]) assert.equal(/\$\d/.test(md), false)
})

test('both skills send the orchestrator to the guide for several runs, and the installer brings it along', () => {
  assert.match(FULL, /`parallel-runs\.md` in this skill's folder/)
  assert.match(SMALL, /`\.\.\/verified-build\/parallel-runs\.md`/)
  assert.match(PARALLEL, /`workdir`/)
  const install = read('install.sh')
  assert.match(install, /cp "\$PARALLEL" "\$T\/skills\/verified-build\/parallel-runs\.md"/)
  assert.match(install, /scp -q "\$PARALLEL" "\$HOST:\$DIR\/skills\/verified-build\/parallel-runs\.md"/)
})

test('the worker agent exists under the name the engine asks for, and has the tools the lanes use', () => {
  const name = /'verified-build-worker'/.exec(SRC)
  assert.ok(name)
  const agent = read('agents', 'verified-build-worker.md')
  assert.match(agent, /^---\nname: verified-build-worker\n/)
  const tools = /^tools: (.*)$/m.exec(agent)[1].split(',').map((t) => t.trim())
  for (const t of ['Read', 'Edit', 'Write', 'Bash']) assert.ok(tools.includes(t), t)
  assert.ok(!/^model:/m.test(agent), 'the engine picks the model per lane')
  assert.match(read('install.sh'), /agents\/verified-build-worker\.md/)
})
