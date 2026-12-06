import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { Component, Spec } from '../src/core/model.ts'
import type { Tx } from '../src/core/tx.ts'
import { applyTxs, validateTxs } from '../src/core/tx.ts'
import { bqcRoot } from '../src/core/store.ts'
import { effectiveStatus, loadCases, reportCase, saveCases } from '../src/core/cases.ts'

const component: Component = {
  id: 'bqc', name: 'BQC', currentVersion: '0.1.0', versions: ['0.1.0'], versionStates: [], dependencies: [],
}

const specs: Spec[] = [
  { parent: null, path: 'bqc', title: 'BQC', body: '' },
  { parent: 'bqc', path: 'bqc/case', title: '用例', body: '' },
]

const bump: Tx = { id: 't9', tree: 'component', path: 'component.bqc.version/0.1.1', action: 'add', value: 'patch' }

test('用例事务新增、修改、删除', () => {
  const add: Tx = {
    id: 't1', tree: 'case', path: 'case.bqc/escape', action: 'add',
    spec: 'spec.bqc/case', title: '转义', ref: 'tests/x.ts::escape',
  }
  const added = applyTxs(component, specs, [], [add], () => '')
  assert.equal(added.cases[0]?.spec, 'bqc/case')
  assert.equal(added.cases[0]?.status, 'none')

  const modify: Tx = { id: 't2', tree: 'case', path: 'case.bqc/escape', field: 'title', action: 'modify', value: '转义正确' }
  const modified = applyTxs(component, specs, added.cases, [modify], () => '')
  assert.equal(modified.cases[0]?.title, '转义正确')

  const remove: Tx = { id: 't3', tree: 'case', path: 'case.bqc/escape', action: 'delete', value: '被新用例取代' }
  const removed = applyTxs(component, specs, modified.cases, [remove], () => '')
  assert.equal(removed.cases.length, 0)
})

test('用例校验：规格必须存在、删除必须给理由', () => {
  const missingSpec: Tx = {
    id: 't1', tree: 'case', path: 'case.bqc/x', action: 'add',
    spec: 'spec.bqc/none', title: 'x', ref: 'r',
  }
  assert.throws(() => validateTxs([missingSpec, bump], component, specs, []), /规格不存在/)

  saveCases
  const noReason: Tx = { id: 't2', tree: 'case', path: 'case.bqc/x', action: 'delete' }
  assert.throws(
    () => validateTxs([noReason, bump], component, specs, [{ path: 'bqc/x', spec: 'bqc/case', title: 'x', ref: 'r', status: 'none' }]),
    /理由/,
  )
})

test('状态绑定提交，提交变化后退回未验证', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-case-'))
  execFileSync('git', ['init'], { cwd: workspace })
  execFileSync('git', ['config', 'user.email', 't@e'], { cwd: workspace })
  execFileSync('git', ['config', 'user.name', 't'], { cwd: workspace })
  writeFileSync(join(workspace, 'a.txt'), 'x', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: workspace })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: workspace })

  const root = bqcRoot(workspace)
  mkdirSync(root, { recursive: true })
  saveCases(root, [{ path: 'bqc/x', spec: 'bqc/case', title: 'x', ref: 'tests/x', status: 'none' }])

  const reported = reportCase(root, 'bqc/x', 'passing')
  assert.match(reported.commit ?? '', /^[0-9a-f]{40}$/)
  assert.equal(effectiveStatus(root, loadCases(root)[0]!).status, 'passing')

  const stale = { ...loadCases(root)[0]!, commit: 'b'.repeat(40) }
  const status = effectiveStatus(root, stale)
  assert.equal(status.status, 'implemented')
  assert.equal(status.stale, true)
})
