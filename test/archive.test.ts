import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, loadComponents, loadIssue, loadSpecs, saveComponents } from '../src/core/store.ts'
import { approveClose, openIssue, rejectClose, requestClose, submitIssue } from '../src/core/issue.ts'

function seed() {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-archive-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '1.0.0', versions: ['1.0.0'], versionStates: [{ version: '1.0.0', status: 'development' }], dependencies: [] }])
  writeFileSync(join(root, 'specs', 'bqc', '1.0.0.json'), JSON.stringify({
    specs: [{ parent: null, path: 'bqc', title: 'BQC', body: 'old' }],
  }), 'utf8')
  return root
}

function issueWithTx(root: string) {
  return openIssue(root, {
    title: '改标题',
    component: 'bqc',
    transactions: [{ id: 't1', node: 'spec.bqc', action: 'modify', fields: { title: '新标题' } }],
  })
}

test('批准后事务落地、议题归档且仍可读取', () => {
  const root = seed()
  const issue = issueWithTx(root)
  submitIssue(root, issue.id)
  requestClose(root, issue.id, '改标题')
  const { version } = approveClose(root, issue.id)

  assert.equal(version, '1.0.0')
  assert.equal(loadSpecs(root, 'bqc', '1.0.0')[0]?.title, '新标题')
  assert.equal(existsSync(join(root, 'issues', issue.id)), false)
  assert.ok(existsSync(join(root, 'archive', issue.id, 'issue.json')))
  assert.equal(loadIssue(root, issue.id).status, 'resolved')
  assert.equal(loadComponents(root)[0]?.currentVersion, '1.0.0')
})

test('打回退回修改中并记录原因，事务不落地', () => {
  const root = seed()
  const issue = issueWithTx(root)
  submitIssue(root, issue.id)
  requestClose(root, issue.id, '改标题')
  rejectClose(root, issue.id, '标题不够清楚')

  const after = loadIssue(root, issue.id)
  assert.equal(after.status, 'editing')
  assert.equal(after.rejection?.reason, '标题不够清楚')
  assert.equal(loadSpecs(root, 'bqc', '1.0.0')[0]?.title, 'BQC')
})

test('批准会写出新版本快照并更新当前版本', () => {
  const root = seed()
  const issue = issueWithTx(root)
  submitIssue(root, issue.id)
  requestClose(root, issue.id, '改标题')
  approveClose(root, issue.id)

  const snapshot = join(root, 'specs', 'bqc', '1.0.0.json')
  const data = JSON.parse(readFileSync(snapshot, 'utf8')) as { specs: { title: string }[] }
  assert.equal(data.specs[0]?.title, '新标题')
})
