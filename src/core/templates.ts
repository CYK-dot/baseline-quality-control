/** 评审材料模板：按事务地址做最长匹配。 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Tx } from './tx.ts'

export interface ReviewTemplate {
  /** 匹配模式，* 为通配；例如 spec.*.case/* */
  match: string
  /** 材料里的一级说明 */
  title: string
  body: string
}

const BUILTIN: ReviewTemplate[] = [
  {
    match: '*',
    title: '通用变更',
    body: '- 变更说明：\\n- 影响范围：\\n- 风险与假设：\\n- 验证方式：',
  },
  {
    match: 'spec.*',
    title: '规格变更',
    body: [
      '- 承诺变化：这次规格从什么变成什么',
      '- 影响范围：涉及哪些特性、接口或用户行为',
      '- 失败语义：改动后失败时表现是否变化',
      '- 非目标：这次明确不承诺什么',
      '- 验收证据：用什么证明承诺成立',
    ].join('\n'),
  },
  {
    match: 'spec.*.case/*',
    title: '测试用例',
    body: [
      '- 目标：这条用例要证伪哪一句承诺',
      '- 前置条件：环境、数据与依赖状态',
      '- 输入：具体输入数据，包括边界与非法值',
      '- 步骤与期望：每一步动作对应一个可观测结果',
      '- 失败判定：出现什么现象即判定失败',
      '- 非目标：这条用例不覆盖什么',
      '- 测试位置：仓库中的测试代码位置',
      '- 可证伪说明：为什么它能推翻规格，而不是只跑通流程',
      '- 独立性：能否脱离其他用例单独执行',
    ].join('\n'),
  },
  {
    match: 'case.*',
    title: '测试用例',
    body: [
      '- 目标：这条用例要证伪哪一句承诺',
      '- 前置条件：环境、数据与依赖状态',
      '- 输入：具体输入数据，包括边界与非法值',
      '- 步骤与期望：每一步动作对应一个可观测结果',
      '- 失败判定：出现什么现象即判定失败',
      '- 非目标：这条用例不覆盖什么',
      '- 测试位置：仓库中的测试代码位置',
      '- 可证伪说明：为什么它能推翻规格，而不是只跑通流程',
      '- 独立性：能否脱离其他用例单独执行',
    ].join('\n'),
  },
  {
    match: 'component.*.version/*',
    title: '版本变更',
    body: [
      '- 版本意图：这次递增对应什么变化',
      '- 兼容性：是否破坏既有规格',
      '- 迁移方式：使用者需要做什么',
      '- 回滚方式：出问题时怎么退回',
    ].join('\n'),
  },
  {
    match: 'component.*.dependency/*',
    title: '引用变更',
    body: [
      '- 影响面：本组件如何依赖该子组件',
      '- 版本约束：为什么取这个版本',
      '- 风险：子组件行为变化会带来什么',
    ].join('\n'),
  },
]

/** 工作区可用 .bqc/templates/*.md 覆盖，首行 `match: <pattern>`。 */
function workspaceTemplates(root: string): ReviewTemplate[] {
  const dir = join(root, 'templates')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(name => name.endsWith('.md'))
    .map(name => {
      const text = readFileSync(join(dir, name), 'utf8')
      const match = /^match:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? '*'
      const title = /^title:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? name
      const body = text.replace(/^---[\s\S]*?---\s*/, '').replace(/^match:.*$/m, '').replace(/^title:.*$/m, '').trim()
      return { match, title, body }
    })
}

function specificity(pattern: string): number {
  return pattern.replace(/\*/g, '').length
}

function matches(pattern: string, address: string): boolean {
  const regex = new RegExp(`^${pattern.split('*').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)
  return regex.test(address)
}

export function txAddress(tx: Tx): string {
  const path = (tx.path ?? '').replace(/^(?:spec|component|case)\./, '')
  if ((tx as Record<string, unknown>).case) return `${tx.tree}.${path}.case/${String((tx as Record<string, unknown>).case)}`
  if (tx.tree === 'case') return `case.${path}`
  return `${tx.tree}.${path}`
}

export function pickTemplate(root: string, tx: Tx): ReviewTemplate {
  const address = txAddress(tx)
  const all = [...workspaceTemplates(root), ...BUILTIN]
  const candidates = all.filter(template => matches(template.match, address))
  if (candidates.length === 0) return BUILTIN[0]!
  return candidates.sort((a, b) => specificity(b.match) - specificity(a.match))[0]!
}

export function sectionFor(root: string, tx: Tx): string {
  const template = pickTemplate(root, tx)
  return `## ${txAddress(tx)}.${tx.action}\n\n> 模板：${template.title}（${template.match}）\n\n${template.body}\n`
}
