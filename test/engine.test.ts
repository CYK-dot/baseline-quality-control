import assert from 'node:assert/strict'
import test from 'node:test'
import type { Case } from '../src/core/cases.ts'
import type { Component, Spec } from '../src/core/model.ts'
import { validateAndApply, type Tx } from '../src/core/tx.ts'

const component: Component = {
  id: 'bqc', name: 'BQC', currentVersion: '1.0.0', versions: ['1.0.0'], versionStates: [{ version: '1.0.0', status: 'development' }], dependencies: [],
}
const specs: Spec[] = [{ parent: null, path: 'bqc', title: 'BQC', body: 'root' }]
const cases: Case[] = []
const draft = { component, specs, cases }

test('新增规格 = 父节点 children + 子节点字段，两条事务', () => {
  const txs: Tx[] = [
    { id: 't1', node: 'spec.bqc', action: 'modify', fields: { children: ['bqc/ui'] } },
    { id: 't2', node: 'spec.bqc/ui', action: 'modify', fields: { title: '界面', body: '只读' } },
  ]
  const result = validateAndApply(txs, draft)
  assert.equal(result.draft.specs.find(s => s.path === 'bqc/ui')?.title, '界面')
})

test('只有父节点事务会留下空壳，执行后校验拒绝', () => {
  const txs: Tx[] = [{ id: 't1', node: 'spec.bqc', action: 'modify', fields: { children: ['bqc/ui'] } }]
  assert.throws(() => validateAndApply(txs, draft), /标题/)
})

test('单值字段给数组、多值字段给标量都会被拒绝', () => {
  assert.throws(() => validateAndApply([{ id: 't1', node: 'spec.bqc', action: 'modify', fields: { title: ['x'] } }], draft), /单值/)
  assert.throws(() => validateAndApply([{ id: 't1', node: 'spec.bqc', action: 'modify', fields: { children: 'bqc/ui' } }], draft), /多值/)
})

test('容器字段整体替换：版本状态与子组件', () => {
  const txs: Tx[] = [{
    id: 't1', node: 'component.bqc', action: 'modify', fields: {
      name: 'BQC', versions: [{ version: '1.0.0', status: 'eos' }, { version: '1.1.0', status: 'development' }],
      'sub-components': ['lib-x@1.2.0'],
    },
  }]
  const result = validateAndApply(txs, draft)
  assert.deepEqual(result.draft.component.versions, ['1.0.0', '1.1.0'])
  assert.equal(result.draft.component.currentVersion, '1.1.0')
  assert.equal(result.draft.component.dependencies[0]?.component, 'lib-x')
})

test('用例可挂多规格但不可跨组件，状态不可通过事务改', () => {
  const multi: Case = { id: 'escape', title: '转义', ref: 'tests/x', specs: ['bqc'], status: 'none' }
  const next = validateAndApply([{ id: 't1', node: 'case.escape', action: 'modify', fields: { title: '转义正确' } }], { ...draft, specs: [...specs], cases: [multi] })
  assert.equal(next.draft.cases[0]?.title, '转义正确')

  assert.throws(() => validateAndApply([{ id: 't2', node: 'case.escape', action: 'modify', fields: { status: 'passing' } }], { ...draft, cases: [multi] }), /只读/)
})

test('从 children 摘除子节点但不删除会被拒绝', () => {
  const withChild: Spec[] = [...specs, { parent: 'bqc', path: 'bqc/ui', title: '界面', body: '' }]
  assert.throws(() => validateAndApply([{ id: 't1', node: 'spec.bqc', action: 'modify', fields: { children: [] } }], { ...draft, specs: withChild }), /父节点/)
})

test('删除规格前必须先处理子规格', () => {
  const withChild: Spec[] = [...specs, { parent: 'bqc', path: 'bqc/ui', title: '界面', body: '' }]
  assert.throws(() => validateAndApply([{ id: 't1', node: 'spec.bqc', action: 'delete' }], { ...draft, specs: withChild }), /子规格/)
  const ok = validateAndApply([{ id: 't1', node: 'spec.bqc/ui', action: 'delete' }], { ...draft, specs: withChild })
  assert.equal(ok.draft.specs.length, 1)
})
