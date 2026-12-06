import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, loadComponents, saveComponents } from '../src/core/store.ts'
import { releaseComponent } from '../src/core/release.ts'
import type { Component } from '../src/core/model.ts'

function seed(workspace: string): { root: string; component: Component } {
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  const component: Component = {
    id: 'bqc',
    name: 'BQC',
    currentVersion: '0.0.3',
    status: 'development',
    versions: ['0.0.1', '0.0.2', '0.0.3'],
    releases: [{ version: '0.0.2', commit: 'a'.repeat(40), releasedAt: '2026-12-01T00:00:00.000Z' }],
    dependencies: [],
  }
  saveComponents(root, [component])
  return { root, component }
}

test('发行记录绑定当前 git 提交', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-release-'))
  execFileSync('git', ['init'], { cwd: workspace })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: workspace })
  execFileSync('git', ['config', 'user.name', 'test'], { cwd: workspace })
  writeFileSync(join(workspace, 'readme.txt'), 'x', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: workspace })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: workspace })

  const { root } = seed(workspace)
  const result = releaseComponent(root, 'bqc')
  assert.equal(result.version, '0.0.3')
  assert.match(result.commit, /^[0-9a-f]{40}$/)

  const component = loadComponents(root)[0]!
  assert.equal(component.status, 'released')
  assert.equal(component.releases.at(-1)?.version, '0.0.3')
  assert.equal(component.releases.at(-1)?.commit, result.commit)
  assert.throws(() => releaseComponent(root, 'bqc'), /已经发行/)
})

test('旧数据缺失状态与发行记录时按缺省补齐', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-legacy-'))
  const root = bqcRoot(workspace)
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'components.json'), JSON.stringify({
    components: [{ id: 'bqc', name: 'BQC', currentVersion: '0.0.1', versions: ['0.0.1'], dependencies: [] }],
  }), 'utf8')

  const component = loadComponents(root)[0]!
  assert.equal(component.status, 'development')
  assert.deepEqual(component.releases, [])
})
