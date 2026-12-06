import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, loadComponents, loadIssue, saveComponents } from '../src/core/store.ts'
import { openIssue, withdrawIssue } from '../src/core/issue.ts'

function seed(): { root: string } {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-withdraw-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '0.2.1', versions: ['0.2.1'], versionStates: [], dependencies: [] }])
  writeFileSync(join(root, 'specs', 'bqc', '0.2.1.json'), JSON.stringify({ specs: [] }), 'utf8')
  return { root }
}

test('撤回议题置为 rejected 并归档', () => {
  const { root } = seed()
  const issue = openIssue(root, { title: '撤回', component: 'bqc' })
  const withdrawn = withdrawIssue(root, issue.id, '方向变了')

  assert.equal(withdrawn.status, 'rejected')
  assert.equal(withdrawn.rejection?.reason, '方向变了')
  assert.equal(existsSync(join(root, 'issues', issue.id)), false)
  assert.equal(existsSync(join(root, 'archive', issue.id, 'issue.json')), true)
  assert.equal(loadIssue(root, issue.id).status, 'rejected')
})

test('已结束的议题不能再次撤回', () => {
  const { root } = seed()
  const issue = openIssue(root, { title: '撤回', component: 'bqc' })
  withdrawIssue(root, issue.id, '第一次')
  assert.throws(() => withdrawIssue(root, issue.id, '第二次'), /无法撤回/)
  assert.equal(loadComponents(root)[0]?.currentVersion, '0.2.1')
})
