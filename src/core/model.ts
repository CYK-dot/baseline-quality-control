/** 领域模型与纯函数：组件、规格、版本。事务解析见 tx.ts。 */

export type Level = 'major' | 'minor' | 'patch'

export interface Dependency {
  component: string
  version: string
}

/** 版本状态：开发中可继续改动，已发行只读，EOS 表示停止维护。 */
export type VersionStatus = 'development' | 'released' | 'eos'

export interface VersionState {
  version: string
  status: VersionStatus
  /** 发行时对应的 git 提交 */
  commit?: string
  releasedAt?: string
}

export interface Component {
  id: string
  name: string
  currentVersion: string
  versions: string[]
  /** 每个版本的状态；缺失即视为开发中 */
  versionStates: VersionState[]
  dependencies: Dependency[]
}

export interface Spec {
  id: string
  parent: string | null
  /** 展示路径，形如 bqc/ui/release */
  path: string
  title: string
  body: string
}

export type IssueStatus = 'editing' | 'pending' | 'closing' | 'resolved' | 'rejected'

export interface Issue {
  id: string
  title: string
  component: string
  baseVersion: string
  status: IssueStatus
  materials: string[]
  transactions: string[]
  closeSummary?: string
  rejection?: { reason: string; at: string }
}

export function parseVersion(value: string): [number, number, number] {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value.trim())
  if (!match) throw new Error(`非法版本号：${value}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export function bumpVersion(value: string, level: Level): string {
  const [major, minor, patch] = parseVersion(value)
  if (level === 'major') return `${major + 1}.0.0`
  if (level === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

export function compareVersion(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

export function stateOf(component: Component, version: string): VersionStatus {
  return component.versionStates.find(state => state.version === version)?.status ?? 'development'
}

export function specByPath(specs: readonly Spec[], path: string): Spec | undefined {
  return specs.find(spec => spec.path === path)
}

export function childrenOf(specs: readonly Spec[], path: string): Spec[] {
  return specs.filter(spec => spec.parent === path)
}

export function parentPath(path: string): string | null {
  const cut = path.lastIndexOf('/')
  return cut === -1 ? null : path.slice(0, cut)
}

export function lastSegment(path: string): string {
  const cut = path.lastIndexOf('/')
  return cut === -1 ? path : path.slice(cut + 1)
}
