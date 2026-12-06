import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, loadComponents, saveComponents } from '../src/core/store.ts'
import { approveClose, openIssue, requestClose, submitIssue } from '../src/core/issue.ts'

function seed(): { root: string } {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-del-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{
    id: 'bqc',
    name: 'BQC',
    currentVersion: '0.0.7',
    versions: ['0.0.5', '0.0.6', '0.0.7'],
    versionStates: [],
    dependencies: [],
  }])
  for (const version of ['0.0.5', '0.0.6', '0.0.7']) {
    writeFileSync(join(root, 'specs', 'bqc', `${version}.json`), JSON.stringify({ specs: [] }), 'utf8')
  }
  return { root }
}

test('删除旧版本会移除版本号与规格快照', () => {
  const { root } = seed()
  const issue = openIssue(root, { title: '清理旧版本', component: 'bqc' })
  const tx = (name: string, body: unknown) => writeFileSync(join(root, 'issues', issue.id, 'tx', name), JSON.stringify(body), 'utf8')

  tx('tx-001.json', { id: 'tx-001', type: 'version.add', component: 'bqc', level: 'patch' })
  tx('tx-002.json', { id: 'tx-002', type: 'version.delete', component: 'bqc', version: '0.0.5' })
  tx('tx-003.json', { id: 'tx-003', type: 'version.delete', component: 'bqc', version: '0.0.6' })

  submitIssue(root, issue.id)
  requestClose(root, issue.id, '清理')
  const { version } = approveClose(root, issue.id)
  assert.equal(version, '0.0.8')

  const component = loadComponents(root)[0]!
  assert.deepEqual(component.versions, ['0.0.7', '0.0.8'])
  assert.equal(existsSync(join(root, 'specs', 'bqc', '0.0.5.json')), false)
  assert.equal(existsSync(join(root, 'specs', 'bqc', '0.0.6.json')), false)
  assert.equal(existsSync(join(root, 'specs', 'bqc', '0.0.7.json')), true)
})

test('不能删除当前版本', () => {
  const { root } = seed()
  const issue = openIssue(root, { title: '删当前', component: 'bqc' })
  const tx = (name: string, body: unknown) => writeFileSync(join(root, 'issues', issue.id, 'tx', name), JSON.stringify(body), 'utf8')

  tx('tx-001.json', { id: 'tx-001', type: 'version.add', component: 'bqc', level: 'patch' })
  tx('tx-002.json', { id: 'tx-002', type: 'version.delete', component: 'bqc', version: '0.0.7' })
  submitIssue(root, issue.id)
  assert.throws(() => requestClose(root, issue.id, 'x'), /当前版本/)
})

test('已发行版本不能删除', () => {
  const { root } = seed()
  const components = loadComponents(root)
  components[0]!.versionStates = [{ version: '0.0.5', status: 'released', commit: 'a'.repeat(40) }]
  saveComponents(root, components)

  const issue = openIssue(root, { title: '删已发行', component: 'bqc' })
  const tx = (name: string, body: unknown) => writeFileSync(join(root, 'issues', issue.id, 'tx', name), JSON.stringify(body), 'utf8')

  tx('tx-001.json', { id: 'tx-001', type: 'version.add', component: 'bqc', level: 'patch' })
  tx('tx-002.json', { id: 'tx-002', type: 'version.delete', component: 'bqc', version: '0.0.5' })
  submitIssue(root, issue.id)
  assert.throws(() => requestClose(root, issue.id, 'x'), /已发行/)
})
