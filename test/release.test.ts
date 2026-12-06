import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, loadComponents, saveComponents } from '../src/core/store.ts'
import { approveClose, openIssue, requestClose, submitIssue } from '../src/core/issue.ts'

function seedRepo(workspace: string): { root: string } {
  execFileSync('git', ['init'], { cwd: workspace })
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: workspace })
  execFileSync('git', ['config', 'user.name', 'test'], { cwd: workspace })
  writeFileSync(join(workspace, 'readme.txt'), 'x', 'utf8')
  execFileSync('git', ['add', '.'], { cwd: workspace })
  execFileSync('git', ['commit', '-m', 'init'], { cwd: workspace })

  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{
    id: 'bqc',
    name: 'BQC',
    currentVersion: '0.0.3',
    versions: ['0.0.1', '0.0.2', '0.0.3'],
    versionStates: [],
    dependencies: [],
  }])
  writeFileSync(join(root, 'specs', 'bqc', '0.0.3.json'), JSON.stringify({ specs: [] }), 'utf8')
  return { root }
}

function writeTx(root: string, issueId: string, name: string, body: unknown): void {
  writeFileSync(join(root, 'issues', issueId, 'tx', name), JSON.stringify(body), 'utf8')
}

test('发行与 EOS 作为组件树事务在批准时执行', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-ver-'))
  const { root } = seedRepo(workspace)

  const issue = openIssue(root, { title: '发行 0.0.3 并停止维护旧版本', component: 'bqc' })
  writeTx(root, issue.id, 'tx-001.json', { id: 'tx-001', type: 'version.status', component: 'bqc', version: '0.0.3', status: 'released' })
  writeTx(root, issue.id, 'tx-002.json', { id: 'tx-002', type: 'version.status', component: 'bqc', version: '0.0.1', status: 'eos' })
  writeTx(root, issue.id, 'tx-003.json', { id: 'tx-003', type: 'version.status', component: 'bqc', version: '0.0.2', status: 'eos' })
  writeTx(root, issue.id, 'tx-004.json', { id: 'tx-004', type: 'version.bump', component: 'bqc', level: 'patch' })

  submitIssue(root, issue.id)
  requestClose(root, issue.id, '发行并 EOS')
  const { version } = approveClose(root, issue.id)
  assert.equal(version, '0.0.4')

  const component = loadComponents(root)[0]!
  const state = (v: string) => component.versionStates.find(item => item.version === v)
  assert.equal(state('0.0.3')?.status, 'released')
  assert.match(state('0.0.3')?.commit ?? '', /^[0-9a-f]{40}$/)
  assert.equal(state('0.0.1')?.status, 'eos')
  assert.equal(state('0.0.2')?.status, 'eos')
  assert.equal(component.currentVersion, '0.0.4')
})

test('已发行版本不能重复发行', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-ver-'))
  const { root } = seedRepo(workspace)
  const components = loadComponents(root)
  components[0]!.versionStates = [{ version: '0.0.3', status: 'released', commit: 'a'.repeat(40) }]
  saveComponents(root, components)

  const issue = openIssue(root, { title: '重复发行', component: 'bqc' })
  writeTx(root, issue.id, 'tx-001.json', { id: 'tx-001', type: 'version.status', component: 'bqc', version: '0.0.3', status: 'released' })
  writeTx(root, issue.id, 'tx-002.json', { id: 'tx-002', type: 'version.bump', component: 'bqc', level: 'patch' })
  submitIssue(root, issue.id)
  assert.throws(() => requestClose(root, issue.id, 'x'), /已经发行/)
})

test('旧数据缺少版本状态时补齐为空并视为开发中', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-legacy-'))
  const root = bqcRoot(workspace)
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'components.json'), JSON.stringify({
    components: [{
      id: 'bqc', name: 'BQC', currentVersion: '0.0.1', versions: ['0.0.1'],
      status: 'released', releases: [{ version: '0.0.1', commit: 'b'.repeat(40), releasedAt: '2026-12-01T00:00:00.000Z' }],
      dependencies: [],
    }],
  }), 'utf8')

  const component = loadComponents(root)[0]!
  assert.deepEqual(component.versionStates, [
    { version: '0.0.1', status: 'released', commit: 'b'.repeat(40), releasedAt: '2026-12-01T00:00:00.000Z' },
  ])
})
