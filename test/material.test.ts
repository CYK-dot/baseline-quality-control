import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, saveComponents } from '../src/core/store.ts'
import { openIssue, submitIssue } from '../src/core/issue.ts'

function seed() {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-issue-')))
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '1.0.0', versions: ['1.0.0'], versionStates: [], dependencies: [] }])
  writeFileSync(join(root, 'specs', 'bqc', '1.0.0.json'), JSON.stringify({ specs: [{ parent: null, path: 'bqc', title: 'BQC', body: '' }] }), 'utf8')
  return { root }
}

test('提交评审要求材料覆盖全部事务', () => {
  const { root } = seed()
  const issue = openIssue(root, {
    title: '测试',
    component: 'bqc',
    transactions: [{ id: 't1', node: 'spec.bqc', action: 'modify', fields: { title: '新标题' } }],
  })
  submitIssue(root, issue.id)
  assert.equal(loadStatus(root, issue.id), 'pending')
})

test('材料缺失或事务不在材料里时拒绝提交', () => {
  const { root } = seed()
  const issue = openIssue(root, {
    title: '测试',
    component: 'bqc',
    transactions: [{ id: 't1', node: 'spec.bqc', action: 'modify', fields: { title: '新标题' } }],
  })
  rmSync(join(root, 'issues', issue.id, 'materials', 'review.md'))
  assert.throws(() => submitIssue(root, issue.id), /缺少评审材料/)

  writeFileSync(join(root, 'issues', issue.id, 'materials', 'review.md'), '# 空材料\n', 'utf8')
  assert.throws(() => submitIssue(root, issue.id), /材料与事务不一致/)
})

function loadStatus(root: string, id: string): string {
  const issue = JSON.parse(readFileSync(join(root, 'issues', id, 'issue.json'), 'utf8'))
  return issue.status
}
