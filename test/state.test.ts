import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { Component } from '../src/core/model.ts'
import { activeVersionOf, loadState, setActiveVersion } from '../src/core/state.ts'
import { bqcRoot } from '../src/core/store.ts'

const component: Component = {
  id: 'bqc', name: 'BQC', currentVersion: '0.0.10', versions: ['0.0.9', '0.0.10'], versionStates: [], dependencies: [],
}

test('默认活跃版本是组件的当前版本', () => {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-state-')))
  assert.equal(activeVersionOf(root, component), '0.0.10')
  assert.deepEqual(loadState(root), { activeVersions: {} })
})

test('切换后持久化，失效时回退到当前版本', () => {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-state-')))
  setActiveVersion(root, component, '0.0.9')
  assert.equal(activeVersionOf(root, component), '0.0.9')
  assert.equal(loadState(root).activeVersions.bqc, '0.0.9')
  assert.throws(() => setActiveVersion(root, component, '9.9.9'), /版本不存在/)

  const later: Component = { ...component, versions: ['0.0.10'] }
  assert.equal(activeVersionOf(root, later), '0.0.10')
})
