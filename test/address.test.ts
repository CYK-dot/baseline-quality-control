import assert from 'node:assert/strict'
import test from 'node:test'
import { assertName, qualified, validName } from '../src/core/address.ts'
import { parseNode } from '../src/core/nodes.ts'

test('节点地址解析出三种类型', () => {
  assert.deepEqual(parseNode('spec.bqc/ui/release'), { type: 'spec', path: 'bqc/ui/release' })
  assert.deepEqual(parseNode('component.bqc'), { type: 'component', path: 'bqc' })
  assert.deepEqual(parseNode('case.escape'), { type: 'case', path: 'escape' })
  assert.throws(() => parseNode('bqc/ui'), /无法识别/)
})

test('带前缀地址生成', () => {
  assert.equal(qualified('spec', 'bqc/ui/release'), 'spec.bqc/ui/release')
  assert.equal(qualified('component', 'bqc'), 'component.bqc')
  assert.equal(qualified('case', 'escape'), 'case.escape')
})

test('名称禁止点与斜杠，允许下划线与减号', () => {
  assert.ok(validName('tx_label-1'))
  assert.ok(!validName('tx.label'))
  assert.ok(!validName('tx/label'))
  assert.throws(() => assertName('a.b', '规格'), /名称/)
})
