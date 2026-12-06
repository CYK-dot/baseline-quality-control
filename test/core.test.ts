import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { applySpecOps, bumpVersion, validateTransactions, type Component, type Spec, type Transaction } from '../src/core/model.ts'
import { approveClose, openIssue, rejectClose, requestClose, submitIssue } from '../src/core/issue.ts'
import { bqcRoot, loadComponents, loadSpecs, saveComponents, saveSpecs } from '../src/core/store.ts'

const payloads = (files: Record<string, string>) => (rel: string) => {
  const value = files[rel]
  if (value === undefined) throw new Error(`缺少 payload：${rel}`)
  return value
}

const tree: Spec[] = [
  { id: 's-car', parent: null, path: 'car', title: 'car', body: '' },
  { id: 's-brake', parent: 's-car', path: 'car/brake', title: 'brake', body: '' },
]

test('版本递增', () => {
  assert.equal(bumpVersion('1.4.2', 'patch'), '1.4.3')
  assert.equal(bumpVersion('1.4.2', 'minor'), '1.5.0')
  assert.equal(bumpVersion('1.4.2', 'major'), '2.0.0')
})

test('新增规格挂接在父节点下', () => {
  const next = applySpecOps(tree, [
    { id: 't1', type: 'spec.add', specId: 's-hand', parent: 's-brake', target: 'car/brake/hand', payload: 'p.md' },
  ], payloads({ 'p.md': '手刹' }))
  assert.equal(next.find(s => s.id === 's-hand')?.path, 'car/brake/hand')
})

test('新增规格拒绝路径与父节点不匹配', () => {
  assert.throws(() => applySpecOps(tree, [
    { id: 't1', type: 'spec.add', specId: 's-x', parent: 's-brake', target: 'car/x', payload: 'p.md' },
  ], payloads({ 'p.md': '' })), /不匹配/)
})

test('删除含子节点的规格被拒绝', () => {
  assert.throws(() => applySpecOps(tree, [
    { id: 't1', type: 'spec.delete', specId: 's-car' },
  ], payloads({})), /子规格/)
})

test('移动规格会重算子孙路径', () => {
  const next = applySpecOps(tree, [
    { id: 't1', type: 'spec.move', specId: 's-brake', parent: null },
  ], payloads({}))
  assert.equal(next.find(s => s.id === 's-brake')?.path, 'brake')
})

test('事务校验要求 version.add，且稳定版本线不允许 patch', () => {
  const component: Component = { id: 'bqc', name: 'BQC', currentVersion: '1.0.0', versions: ['1.0.0'], versionStates: [], dependencies: [] }
  assert.throws(() => validateTransactions([{ id: 't', type: 'spec.delete', specId: 's' }], component), /version.add/)
  assert.throws(() => validateTransactions([
    { id: 't1', type: 'spec.delete', specId: 's' },
    { id: 't2', type: 'version.add', component: 'bqc', level: 'patch' },
  ], component), /patch/)
})

test('0.0.x 打样阶段允许规格变更按 patch 递增', () => {
  const component: Component = { id: 'bqc', name: 'BQC', currentVersion: '0.0.6', versions: ['0.0.6'], versionStates: [], dependencies: [] }
  assert.doesNotThrow(() => validateTransactions([
    { id: 't1', type: 'spec.delete', specId: 's' },
    { id: 't2', type: 'version.add', component: 'bqc', level: 'patch' },
  ], component))
})

test('议题从创建到批准，规格与版本一起落地', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [
    { id: 'bqc', name: 'BQC', currentVersion: '0.0.1', versions: ['0.0.1'], versionStates: [], dependencies: [] },
  ])
  saveSpecs(root, 'bqc', '0.0.1', [{ id: 's-a', parent: null, path: 'a', title: 'a', body: 'old' }])

  const issue = openIssue(root, { title: '改 a', component: 'bqc' })
  const txDir = join(root, 'issues', issue.id, 'tx')
  writeFileSync(join(txDir, 'tx-001.json'), JSON.stringify({ id: 'tx-001', type: 'spec.modify', specId: 's-a', payload: 'payloads/a.md' }))
  writeFileSync(join(txDir, 'tx-002.json'), JSON.stringify({ id: 'tx-002', type: 'version.add', component: 'bqc', level: 'minor' }))
  writeFileSync(join(root, 'issues', issue.id, 'payloads', 'a.md'), 'new')

  submitIssue(root, issue.id)
  requestClose(root, issue.id, '改完了')
  const { version } = approveClose(root, issue.id)

  assert.equal(version, '0.1.0')
  assert.equal(loadComponents(root)[0]?.currentVersion, '0.1.0')
  assert.equal(loadSpecs(root, 'bqc', '0.1.0')[0]?.body, 'new')
})

test('打回后退回 pending 并记录原因', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '0.0.1', versions: ['0.0.1'], versionStates: [], dependencies: [] }])
  saveSpecs(root, 'bqc', '0.0.1', [])

  const issue = openIssue(root, { title: 't', component: 'bqc' })
  writeFileSync(join(root, 'issues', issue.id, 'tx', 'tx-001.json'), JSON.stringify({ id: 'tx-001', type: 'version.add', component: 'bqc', level: 'patch' }))
  submitIssue(root, issue.id)
  requestClose(root, issue.id, 'ok')
  const rejected = rejectClose(root, issue.id, '证据不足')

  assert.equal(rejected.status, 'editing')
  assert.equal(rejected.rejection?.reason, '证据不足')
  assert.equal(rejected.closeSummary, undefined)
})
