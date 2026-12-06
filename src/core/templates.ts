/** 评审模板：按 [节点类型, 动作] 匹配，每个类型两份。 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Tx } from './tx.ts'

export interface ReviewTemplate {
  body: string
}

const BUILTIN: Record<string, string> = {
  'spec.modify': [
    '- 承诺变化：这条规格从什么变成什么',
    '- 影响范围：涉及哪些特性、接口或用户行为',
    '- 失败语义：改动后失败时表现是否变化',
    '- 非目标：这次明确不承诺什么',
    '- 验收证据：用什么证明承诺成立',
  ].join('\n'),
  'spec.delete': [
    '- 删除理由：为什么要放弃这条承诺',
    '- 影响范围：哪些实现与用例需要同步移除',
    '- 替代方案：是否有其他规格接管它',
  ].join('\n'),
  'component.modify': [
    '- 版本意图：这次版本列表变化对应什么',
    '- 兼容性：是否破坏既有规格',
    '- 子组件影响：引用的子组件版本变化带来什么',
    '- 迁移与回滚：使用者需要做什么，出问题怎么退',
  ].join('\n'),
  'component.delete': '- 不允许删除组件。',
  'case.modify': [
    '- 目标：这条用例要证伪哪一句承诺',
    '- 绑定规格：为什么挂在这些规格上',
    '- 前置条件：环境、数据与依赖状态',
    '- 输入：具体输入数据，包括边界与非法值',
    '- 步骤与期望：每一步动作对应一个可观测结果',
    '- 失败判定：出现什么现象即判定失败',
    '- 非目标：这条用例不覆盖什么',
    '- 测试位置：仓库中的测试代码位置',
    '- 可证伪说明：为什么它能推翻规格，而不是只跑通流程',
    '- 独立性：能否脱离其他用例单独执行',
  ].join('\n'),
  'case.delete': [
    '- 删除理由：为什么这条用例不再有效',
    '- 覆盖缺口：删除后哪些规格失去验证',
  ].join('\n'),
  'default.modify': '- 变更说明：\n- 影响范围：\n- 风险与假设：\n- 验证方式：',
  'default.delete': '- 删除理由：\n- 影响范围：',
}

export function pickTemplate(root: string, nodeType: string, action: string): string {
  const dir = join(root, 'templates')
  if (existsSync(dir)) {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.md')) continue
      const text = readFileSync(join(dir, name), 'utf8')
      const match = /^match:\s*(.+)$/m.exec(text)?.[1]?.trim()
      if (match === `${nodeType}.${action}`) return text.replace(/^---[\s\S]*?---\s*/, '').trim()
    }
  }
  return BUILTIN[`${nodeType}.${action}`] ?? BUILTIN[`default.${action}`] ?? BUILTIN['default.modify']!
}

export function sectionFor(root: string, tx: Tx): string {
  const type = tx.node.split('.')[0] ?? 'unknown'
  return `## ${tx.node}.${tx.action}\n\n${pickTemplate(root, type, tx.action)}\n`
}
