/** 评审材料：按事务逐条套用模板生成，交由 AI 填写。 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Tx } from './tx.ts'
import { sectionFor, txAddress } from './templates.ts'

export function reviewTemplate(
  issue: { id: string; title: string; baseVersion: string },
  txs: readonly Tx[],
  root: string,
): string {
  const lines = [
    `# ${issue.title}`,
    '',
    `议题：${issue.id}`,
    `基线版本：${issue.baseVersion}`,
    '',
    '## 变更清单',
    '',
    ...txs.map(tx => `- \`${txAddress(tx)}.${tx.action}\``),
    '',
    '## 评审材料',
    '',
    '> 以下每节按事务类型匹配模板生成，请逐条填写，不要删除模板行。',
    '',
  ]

  for (const tx of txs) lines.push(sectionFor(root, tx), '')

  return `${lines.join('\n')}\n`
}

export function writeTransactionFiles(root: string, issueId: string, txs: readonly Tx[]): void {
  const dir = join(root, 'issues', issueId, 'tx')
  mkdirSync(dir, { recursive: true })
  for (const tx of txs) {
    writeFileSync(join(dir, `${tx.id}.json`), `${JSON.stringify(tx, null, 2)}\n`, 'utf8')
  }
}

export function writeReviewMaterial(root: string, issueId: string, text: string): void {
  const dir = join(root, 'issues', issueId, 'materials')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'review.md'), text, 'utf8')
}
