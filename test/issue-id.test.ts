import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, nextIssueId, saveComponents } from '../src/core/store.ts'
import { openIssue } from '../src/core/issue.ts'

test('议题编号按目录名递增，不依赖记录可解析', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-id-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'issues', 'ISSUE-0001'), { recursive: true })
  mkdirSync(join(root, 'issues', 'ISSUE-0002'), { recursive: true })
  mkdirSync(join(root, 'issues', 'ISSUE-0007'), { recursive: true })
  writeFileSync(join(root, 'issues', 'ISSUE-0007', 'issue.json'), '{ 损坏的 JSON', 'utf8')

  assert.equal(nextIssueId(root), 'ISSUE-0008')
})

test('创建议题不会覆盖同名目录', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-id-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '0.0.7', versions: ['0.0.7'], versionStates: [], dependencies: [] }])
  writeFileSync(join(root, 'specs', 'bqc', '0.0.7.json'), JSON.stringify({ specs: [] }), 'utf8')

  const first = openIssue(root, { title: 'a', component: 'bqc' })
  mkdirSync(join(root, 'issues', 'ISSUE-0002'), { recursive: true })
  const second = openIssue(root, { title: 'b', component: 'bqc' })
  assert.notEqual(first.id, second.id)
  assert.equal(second.id, 'ISSUE-0003')
})
