import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, nextIssueId, saveComponents } from '../src/core/store.ts'
import { openIssue } from '../src/core/issue.ts'

test('归档议题的编号不会被复用', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-id-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'issues', 'ISSUE-0001'), { recursive: true })
  mkdirSync(join(root, 'archive', 'ISSUE-0002'), { recursive: true })
  mkdirSync(join(root, 'archive', 'ISSUE-0003'), { recursive: true })

  assert.equal(nextIssueId(root), 'ISSUE-0004')
})

test('损坏记录也不影响编号递增', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-id-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'issues'), { recursive: true })
  mkdirSync(join(root, 'archive', 'ISSUE-0007'), { recursive: true })
  writeFileSync(join(root, 'issues', 'ISSUE-0006'), 'not a directory', 'utf8')

  assert.equal(nextIssueId(root), 'ISSUE-0008')
})

test('创建议题不会覆盖同名目录', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-id-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '0.0.8', versions: ['0.0.8'], versionStates: [], dependencies: [] }])
  writeFileSync(join(root, 'specs', 'bqc', '0.0.8.json'), JSON.stringify({ specs: [] }), 'utf8')

  const first = openIssue(root, { title: 'a', component: 'bqc' })
  mkdirSync(join(root, 'archive', first.id), { recursive: true })
  writeFileSync(join(root, 'archive', first.id, 'issue.json'), readFileSync(join(root, 'issues', first.id, 'issue.json')))
  rmSync(join(root, 'issues', first.id), { recursive: true, force: true })
  const second = openIssue(root, { title: 'b', component: 'bqc' })
  assert.equal(second.id, 'ISSUE-0002')
  assert.equal(JSON.parse(readFileSync(join(root, 'archive', first.id, 'issue.json'), 'utf8')).title, 'a')
})
