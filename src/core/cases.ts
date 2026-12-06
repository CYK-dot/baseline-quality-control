/** 规格看护用例：平铺的黑盒契约，可绑定多个规格，不承担白盒测试。 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { headCommit } from './git.ts'

export type CaseStatus = 'none' | 'implemented' | 'passing' | 'failing'

export interface Case {
  id: string
  title: string
  ref: string
  specs: string[]
  status: CaseStatus
  commit?: string
  verifiedAt?: string
}

const STATUSES: CaseStatus[] = ['none', 'implemented', 'passing', 'failing']

export function parseCaseStatus(value: string): CaseStatus {
  if (!STATUSES.includes(value as CaseStatus)) throw new Error(`未知用例状态：${value}`)
  return value as CaseStatus
}

function file(root: string): string {
  return join(root, 'cases.json')
}

export function loadCases(root: string): Case[] {
  if (!existsSync(file(root))) return []
  try {
    const parsed = JSON.parse(readFileSync(file(root), 'utf8')) as { cases?: Case[] }
    return (parsed.cases ?? []).map(item => ({
      id: item.id,
      title: item.title,
      ref: item.ref,
      specs: Array.isArray(item.specs) ? item.specs : [],
      status: item.status ?? 'none',
      ...(item.commit ? { commit: item.commit } : {}),
      ...(item.verifiedAt ? { verifiedAt: item.verifiedAt } : {}),
    }))
  } catch {
    return []
  }
}

export function saveCases(root: string, cases: Case[]): void {
  writeFileSync(file(root), `${JSON.stringify({ cases }, null, 2)}\n`, 'utf8')
}

/** 通过或失败绑定提交，提交变化后视为过期。 */
export function effectiveStatus(root: string, item: Case): { status: CaseStatus; stale: boolean } {
  if (item.status !== 'passing' && item.status !== 'failing') return { status: item.status, stale: false }
  if (!item.commit) return { status: 'implemented', stale: true }
  try {
    return headCommit(root) === item.commit ? { status: item.status, stale: false } : { status: 'implemented', stale: true }
  } catch {
    return { status: 'implemented', stale: true }
  }
}

export function reportCase(root: string, id: string, status: string, commit?: string): Case {
  const cases = loadCases(root)
  const item = cases.find(entry => entry.id === id)
  if (!item) throw new Error(`用例不存在：${id}`)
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

/** 多规格绑定属于上帝用例坏味道，界面据此提示。 */
export function isGodCase(item: Case): boolean {
  return item.specs.length > 1
}
