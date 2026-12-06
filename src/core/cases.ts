/** 测试用例：绑定到规格地址，状态绑定提交。 */
import { headCommit } from './git.ts'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type CaseStatus = 'none' | 'implemented' | 'passing' | 'failing'

export interface Case {
  /** 组件内唯一，形如 bqc/escape */
  path: string
  /** 绑定到的规格地址 */
  spec: string
  title: string
  /** 测试代码位置，如 tests/export_test.ts::escapes */
  ref: string
  status: CaseStatus
  /** 最近一次通过的提交 */
  commit?: string
  verifiedAt?: string
}

const STATUSES: CaseStatus[] = ['none', 'implemented', 'passing', 'failing']

export function parseCaseStatus(value: string): CaseStatus {
  if (!STATUSES.includes(value as CaseStatus)) throw new Error(`未知用例状态：${value}`)
  return value as CaseStatus
}

export function caseFile(root: string): string {
  return join(root, 'cases.json')
}

export function loadCases(root: string): Case[] {
  if (!existsSync(caseFile(root))) return []
  try {
    const parsed = JSON.parse(readFileSync(caseFile(root), 'utf8')) as { cases?: Case[] }
    return parsed.cases ?? []
  } catch {
    return []
  }
}

export function saveCases(root: string, cases: Case[]): void {
  writeFileSync(caseFile(root), `${JSON.stringify({ cases }, null, 2)}\n`, 'utf8')
}

/** 状态绑定提交：提交变了，通过或失败都退回未验证。 */
export function effectiveStatus(root: string, item: Case): { status: CaseStatus; stale: boolean } {
  if (item.status !== 'passing' && item.status !== 'failing') return { status: item.status, stale: false }
  if (!item.commit) return { status: 'implemented', stale: true }
  try {
    const head = headCommit(root)
    return head === item.commit ? { status: item.status, stale: false } : { status: 'implemented', stale: true }
  } catch {
    return { status: 'implemented', stale: true }
  }
}

export function reportCase(root: string, path: string, status: string, commit?: string): Case {
  const cases = loadCases(root)
  const item = cases.find(entry => entry.path === path)
  if (!item) throw new Error(`用例不存在：${path}`)
  const next = parseCaseStatus(status)
  if (next === 'passing' || next === 'failing') {
    const sha = commit ?? (() => {
      try {
        return headCommit(root)
      } catch {
        throw new Error('通过或失败状态必须提供提交')
      }
    })()
    item.status = next
    item.commit = sha
    item.verifiedAt = new Date().toISOString()
  } else {
    item.status = next
    delete item.commit
    delete item.verifiedAt
  }
  saveCases(root, cases)
  return item
}
