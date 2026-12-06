import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { Component, Spec } from '../src/core/model.ts'
import { applyTxs, txLabel, txName, validateTxs, type Tx } from '../src/core/tx.ts'
import { approveClose, openIssue, requestClose, submitIssue } from '../src/core/issue.ts'
import { bqcRoot, loadComponents, loadSpecs, saveComponents } from '../src/core/store.ts'

const component: Component = {
  id: 'bqc', name: 'BQC', currentVersion: '0.0.8', versions: ['0.0.7', '0.0.8'], versionStates: [], dependencies: [],
}

const tree: Spec[] = [
  { id: 'bqc', parent: null, path: 'bqc', title: 'BQC', body: 'root' },
  { id: 'bqc/ui', parent: 'bqc', path: 'bqc/ui', title: '界面', body: 'old' },
  { id: 'bqc/ui/release', parent: 'bqc/ui', path: 'bqc/ui/release', title: '发布', body: 'r' },
]

const payload = (files: Record<string, string>) => (rel: string) => {
  const value = files[rel]
  if (value === undefined) throw new Error(`缺少 payload：${rel}`)
  return value
}

test('事务名称按 路径.字段.动作 生成', () => {
  assert.equal(txName({ id: 'a', tree: 'spec', path: 'bqc/ui', field: 'body', action: 'modify' }), 'spec.bqc/ui.body.modify')
  assert.equal(txName({ id: 'b', tree: 'spec', path: 'bqc/ui', action: 'delete' }), 'spec.bqc/ui.delete')
})

test('短标签省略组件前缀', () => {
  assert.equal(txLabel({ id: 'a', tree: 'spec', path: 'bqc/tx/spec', field: 'body', action: 'modify' }).label, '修改 tx/spec')
  assert.equal(txLabel({ id: 'b', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' }).label, '递增版本 0.0.9')
  assert.equal(txLabel({ id: 'c', tree: 'component', path: 'bqc.version/0.0.9', field: 'status', action: 'modify', value: 'released' }).label, '修改版本 0.0.9 状态')
})

test('规格新增、改正文、移动与删除', () => {
  const add = { id: 't1', tree: 'spec', path: 'bqc/ui/history', action: 'add', value: '历史', payload: 'a.md' } as Tx
  const added = applyTxs(component, tree, [add], payload({ 'a.md': '发版' }))
  assert.equal(added.specs.find(s => s.path === 'bqc/ui/history')?.title, '历史')

  const modify = { id: 't2', tree: 'spec', path: 'bqc/ui', field: 'body', action: 'modify', payload: 'b.md' } as Tx
  const modified = applyTxs(component, tree, [modify], payload({ 'b.md': 'new' }))
  assert.equal(modified.specs.find(s => s.path === 'bqc/ui')?.body, 'new')

  const move = { id: 't3', tree: 'spec', path: 'bqc/ui', field: 'parent', action: 'modify', value: null } as Tx
  assert.throws(() => validateTxs([move, { id: 't4', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' } as Tx], component, tree), /根级/)
})

test('删除含子规格被拒绝', () => {
  const del = { id: 't1', tree: 'spec', path: 'bqc/ui', action: 'delete' } as Tx
  assert.throws(() => validateTxs([del, { id: 't2', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' } as Tx], component, tree), /子规格/)
})

test('版本递增要求版本号与级别一致', () => {
  const wrong = { id: 't1', tree: 'component', path: 'bqc.version/0.1.0', action: 'add', value: 'patch' } as Tx
  assert.throws(() => validateTxs([wrong], component), /应为 0\.0\.9/)
  const right = { id: 't2', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' } as Tx
  assert.doesNotThrow(() => validateTxs([right], component))
})

test('版本状态与删除规则', () => {
  const release = { id: 't1', tree: 'component', path: 'bqc.version/0.0.7', field: 'status', action: 'modify', value: 'released' } as Tx
  const bump = { id: 't2', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' } as Tx
  assert.doesNotThrow(() => validateTxs([release, bump], component))

  const delCurrent = { id: 't3', tree: 'component', path: 'bqc.version/0.0.8', action: 'delete' } as Tx
  assert.throws(() => validateTxs([delCurrent, bump], component), /当前版本/)

  const released: Component = { ...component, versionStates: [{ version: '0.0.7', status: 'released' }] }
  const delReleased = { id: 't4', tree: 'component', path: 'bqc.version/0.0.7', action: 'delete' } as Tx
  assert.throws(() => validateTxs([delReleased, bump], released), /已发行/)
})

test('未知字段与旧格式事务被拒绝', () => {
  const unknownField = { id: 't1', tree: 'spec', path: 'bqc/ui', field: 'color', action: 'modify', value: 'red' } as Tx
  assert.throws(() => validateTxs([unknownField, { id: 't2', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' } as Tx], component, tree), /不支持字段/)

  const legacy = { id: 't3', type: 'spec.delete', specId: 's' } as unknown as Tx
  assert.throws(() => validateTxs([legacy], component), /旧格式/)
})

test('议题从创建到批准，规格与版本一起落地', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-tx-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [component])
  writeFileSync(join(root, 'specs', 'bqc', '0.0.8.json'), JSON.stringify({ specs: tree }), 'utf8')

  const issue = openIssue(root, { title: '加规格', component: 'bqc' })
  writeFileSync(join(root, 'issues', issue.id, 'payloads', 'a.md'), '发版', 'utf8')
  writeFileSync(join(root, 'issues', issue.id, 'tx', 'tx-001.json'),
    JSON.stringify({ id: 'tx-001', tree: 'spec', path: 'bqc/ui/history', action: 'add', value: '历史', payload: 'payloads/a.md' }), 'utf8')
  writeFileSync(join(root, 'issues', issue.id, 'tx', 'tx-002.json'),
    JSON.stringify({ id: 'tx-002', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' }), 'utf8')

  submitIssue(root, issue.id)
  requestClose(root, issue.id, '完成')
  const { version } = approveClose(root, issue.id)
  assert.equal(version, '0.0.9')
  assert.equal(loadComponents(root)[0]?.currentVersion, '0.0.9')
  assert.equal(loadSpecs(root, 'bqc', '0.0.9').find(s => s.path === 'bqc/ui/history')?.title, '历史')
})
