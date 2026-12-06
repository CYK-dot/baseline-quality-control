import assert from 'node:assert/strict'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, loadComponents, loadSpecs } from '../src/core/store.ts'
import { loadCases } from '../src/core/cases.ts'
import { initWorkspace } from '../src/core/bootstrap.ts'

test('初始化生成根组件、根规格与空用例', () => {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-init-')))
  const result = initWorkspace(root, { component: 'demo', name: '演示组件', specTitle: '演示', specBody: '对外能力' })

  assert.equal(result.version, '0.1.0')
  const component = loadComponents(root)[0]!
  assert.equal(component.id, 'demo')
  assert.equal(component.currentVersion, '0.1.0')
  const specs = loadSpecs(root, 'demo', '0.1.0')
  assert.equal(specs[0]?.path, 'demo')
  assert.equal(specs[0]?.title, '演示')
  assert.equal(specs[0]?.body, '对外能力')
  assert.deepEqual(loadCases(root), [])
})

test('重复初始化与非法名称都会被拒绝', () => {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-init-')))
  initWorkspace(root, { component: 'demo', name: '演示' })
  assert.throws(() => initWorkspace(root, { component: 'other', name: '另一个' }), /已初始化/)
  const other = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-init-')))
  assert.throws(() => initWorkspace(other, { component: 'a.b', name: 'x' }), /名称/)
  assert.throws(() => initWorkspace(other, { component: 'ok', name: 'x', version: '1' }), /版本/)
  assert.equal(existsSync(join(other, 'components.json')), false)
})
