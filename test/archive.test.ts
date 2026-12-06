import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, listArchivedIssues, listIssues, loadIssue, saveComponents } from '../src/core/store.ts'
import { approveClose, openIssue, requestClose, submitIssue } from '../src/core/issue.ts'

test('议题关闭后进入归档，仍可按 id 追溯', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-archive-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '0.0.8', versions: ['0.0.8'], versionStates: [], dependencies: [] }])
  writeFileSync(join(root, 'specs', 'bqc', '0.0.8.json'), JSON.stringify({ specs: [] }), 'utf8')

  const issue = openIssue(root, { title: '归档验证', component: 'bqc' })
  writeFileSync(join(root, 'issues', issue.id, 'tx', 'tx-001.json'),
    JSON.stringify({ id: 'tx-001', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' }), 'utf8')
  submitIssue(root, issue.id)
  requestClose(root, issue.id, '收尾')
  approveClose(root, issue.id)

  assert.deepEqual(listIssues(root).map(i => i.id), [])
  assert.deepEqual(listArchivedIssues(root).map(i => i.id), [issue.id])

  const archived = loadIssue(root, issue.id)
  assert.equal(archived.status, 'resolved')
  assert.equal(archived.closeSummary, '收尾')
})
