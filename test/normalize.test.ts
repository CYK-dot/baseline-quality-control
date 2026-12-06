import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot, loadSpecs } from '../src/core/store.ts'

test('旧数据的末段 parent 会补齐成完整路径', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-parent-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  writeFileSync(join(root, 'specs', 'bqc', '0.1.0.json'), JSON.stringify({
    specs: [
      { parent: null, path: 'bqc', title: 'BQC', body: '' },
      { parent: 'bqc', path: 'bqc/nfr', title: '非功能', body: '' },
      { parent: 'nfr', path: 'bqc/nfr/performance', title: '性能', body: '' },
      { parent: 'nfr', path: 'bqc/nfr/local', title: '本地', body: '' },
    ],
  }), 'utf8')

  const specs = loadSpecs(root, 'bqc', '0.1.0')
  assert.equal(specs.filter(spec => spec.parent === 'bqc/nfr').length, 2)
  assert.ok(specs.every(spec => spec.parent === null || specs.some(other => other.path === spec.parent)))
})
