import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { bqcRoot } from '../src/core/store.ts'
import { pickTemplate, sectionFor } from '../src/core/templates.ts'

test('内置模板按 节点类型.动作 命中', () => {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-tpl-')))
  assert.match(pickTemplate(root, 'case', 'modify'), /失败判定/)
  assert.match(pickTemplate(root, 'component', 'modify'), /版本意图/)
  assert.match(pickTemplate(root, 'unknown', 'modify'), /变更说明/)
})

test('工作区模板可覆盖内置模板', () => {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-tpl-')))
  mkdirSync(join(root, 'templates'), { recursive: true })
  writeFileSync(join(root, 'templates', 'spec.modify.md'), [
    '---',
    'match: spec.modify',
    '---',
    '- 自定义承诺变化说明',
  ].join('\n'), 'utf8')

  const text = pickTemplate(root, 'spec', 'modify')
  assert.match(text, /自定义承诺变化说明/)
})

test('材料小节标题使用节点地址与动作', () => {
  const root = bqcRoot(mkdtempSync(join(tmpdir(), 'bqc-tpl-')))
  const section = sectionFor(root, { id: 't1', node: 'case.escape', action: 'modify', fields: { title: 'x' } })
  assert.match(section, /^## case\.escape\.modify/m)
})
