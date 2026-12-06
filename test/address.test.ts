import assert from 'node:assert/strict'
import test from 'node:test'
import { dotAlias, parseAddress, validName } from '../src/core/address.ts'

test('两种索引写法映射到同一地址', () => {
  assert.deepEqual(parseAddress('bqc/ui/release'), { tree: 'spec', componentId: 'bqc', kind: 'spec', path: 'bqc/ui/release' })
  assert.deepEqual(parseAddress('bqc.ui.release'), { tree: 'spec', componentId: 'bqc', kind: 'spec', path: 'bqc/ui/release' })
  assert.deepEqual(parseAddress('bqc.version/0.0.9'), { tree: 'component', componentId: 'bqc', kind: 'version', id: '0.0.9' })
  assert.deepEqual(parseAddress('bqc.version.0.0.9'), { tree: 'component', componentId: 'bqc', kind: 'version', id: '0.0.9' })
  assert.deepEqual(parseAddress('bqc'), { tree: 'component', componentId: 'bqc', kind: 'component' })
})

test('树前缀可显式声明', () => {
  assert.equal(parseAddress('spec.bqc.ui.release').tree, 'spec')
  assert.equal(parseAddress('component.bqc.version.0.0.9').kind, 'version')
  assert.throws(() => parseAddress('spec.bqc.version/0.0.9'), /成员路径/)
})

test('点号别名往返一致', () => {
  assert.equal(dotAlias('bqc/ui/release'), 'bqc.ui.release')
  assert.equal(dotAlias('bqc.version/0.0.9'), 'bqc.version.0.0.9')
  assert.equal(dotAlias('bqc.dependency/lib-x'), 'bqc.dependency.lib-x')
})

test('名称禁止点与斜杠，允许下划线与减号', () => {
  assert.ok(validName('tx_label-1'))
  assert.ok(!validName('tx.label'))
  assert.ok(!validName('tx/label'))
})
