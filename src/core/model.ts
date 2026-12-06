/** 领域模型与纯函数：规格树、版本号、事务校验。不含 IO。 */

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
  /** 展示路径，由父子关系派生，形如 app/car/brake */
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

export type Transaction =
  | { id: string; type: 'spec.add'; specId: string; parent: string | null; target: string; payload: string }
  | { id: string; type: 'spec.modify'; specId: string; payload: string }
  | { id: string; type: 'spec.delete'; specId: string }
  | { id: string; type: 'spec.move'; specId: string; parent: string | null }
  | { id: string; type: 'version.add'; component: string; level: Level }
  | { id: string; type: 'version.update'; component: string; version: string; status: 'released' | 'eos' }
  | { id: string; type: 'version.delete'; component: string; version: string }
  | { id: string; type: 'dependency.update'; component: string; dependency: string; version: string }

/** 事务按前缀归域：spec.* 改规格树，version.* 与 dependency.* 改组件树。 */
export const SPEC_PREFIX = 'spec.'

export function parseVersion(v: string): [number, number, number] {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())
  if (!m) throw new Error(`非法版本号：${v}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

export function bumpVersion(v: string, level: Level): string {
  const [major, minor, patch] = parseVersion(v)
  if (level === 'major') return `${major + 1}.0.0`
  if (level === 'minor') return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

export function compareVersion(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

function byId(specs: readonly Spec[]): Map<string, Spec> {
  return new Map(specs.map(s => [s.id, s]))
}

export function childrenOf(specs: readonly Spec[], id: string | null): Spec[] {
  return specs.filter(s => s.parent === id)
}

export function descendantsOf(specs: readonly Spec[], id: string): Spec[] {
  const index = byId(specs)
  const out: Spec[] = []
  const walk = (parent: string) => {
    for (const s of specs) {
      if (s.parent !== parent) continue
      out.push(s)
      walk(s.id)
    }
  }
  if (index.has(id)) walk(id)
  return out
}

function pathOf(specs: readonly Spec[], id: string): string {
  const index = byId(specs)
  const parts: string[] = []
  let cur: Spec | undefined = index.get(id)
  let guard = 0
  while (cur && guard++ < 1000) {
    parts.unshift(cur.path.split('/').pop() ?? cur.id)
    cur = cur.parent ? index.get(cur.parent) : undefined
  }
  return parts.join('/')
}

function repath(specs: readonly Spec[], id: string): void {
  const index = byId(specs)
  const node = index.get(id)
  if (!node) return
  node.path = pathOf(specs, id)
  for (const child of specs.filter(s => s.parent === id)) repath(specs, child.id)
}

function lastSegment(path: string): string {
  const parts = path.split('/').filter(Boolean)
  const seg = parts[parts.length - 1]
  if (!seg) throw new Error(`规格路径为空：${path}`)
  return seg
}

/** 校验并应用规格事务，返回新的规格列表。 */
export function applySpecOps(
  specs: readonly Spec[],
  ops: readonly Transaction[],
  readPayload: (relativePath: string) => string,
): Spec[] {
  let next = specs.map(s => ({ ...s }))

  for (const op of ops) {
    if (!op.type.startsWith(SPEC_PREFIX)) continue
    const index = byId(next)

    if (op.type === 'spec.add') {
      if (index.has(op.specId)) throw new Error(`规格已存在：${op.specId}`)
      const parent = op.parent ? index.get(op.parent) : undefined
      if (op.parent && !parent) throw new Error(`父规格不存在：${op.parent}`)
      const seg = lastSegment(op.target)
      const basePath = parent ? `${parent.path}/` : ''
      if (op.target !== `${basePath}${seg}`) throw new Error(`target 与 parent 不匹配：${op.target}`)
      if (next.some(s => s.path === op.target)) throw new Error(`路径已被占用：${op.target}`)
      const body = readPayload(op.payload)
      next.push({ id: op.specId, parent: op.parent, path: op.target, title: seg, body })
      continue
    }

    if (op.type === 'spec.modify') {
      const node = index.get(op.specId)
      if (!node) throw new Error(`规格不存在：${op.specId}`)
      node.body = readPayload(op.payload)
      continue
    }

    if (op.type === 'spec.delete') {
      const node = index.get(op.specId)
      if (!node) throw new Error(`规格不存在：${op.specId}`)
      if (next.some(s => s.parent === op.specId)) throw new Error(`存在子规格，需先处理：${op.specId}`)
      next = next.filter(s => s.id !== op.specId)
      continue
    }

    if (op.type === 'spec.move') {
      const node = index.get(op.specId)
      if (!node) throw new Error(`规格不存在：${op.specId}`)
      if (op.parent === op.specId) throw new Error('不能移动到自身之下')
      if (op.parent) {
        if (!index.has(op.parent)) throw new Error(`父规格不存在：${op.parent}`)
        if (descendantsOf(next, op.specId).some(d => d.id === op.parent)) {
          throw new Error('移动会形成环')
        }
      }
      node.parent = op.parent
      repath(next, op.specId)
      const nodePath = byId(next).get(op.specId)?.path
      if (nodePath && next.some(s => s.id !== op.specId && s.path === nodePath)) {
        throw new Error(`路径冲突：${nodePath}`)
      }
    }
  }

  return next
}

/** 提交时校验：事务自身合法性与版本递增规则。 */
export function validateTransactions(
  txs: readonly Transaction[],
  component: Component,
): void {
  const ids = new Set<string>()
  const specIds = new Set<string>()
  for (const tx of txs) {
    if (ids.has(tx.id)) throw new Error(`事务 id 重复：${tx.id}`)
    ids.add(tx.id)
    if (tx.type.startsWith(SPEC_PREFIX)) {
      const key = (tx as { specId: string }).specId
      if (specIds.has(key)) throw new Error(`同一议题内重复操作规格：${key}`)
      specIds.add(key)
      continue
    }
    if (tx.type === 'version.add' && tx.component !== component.id) {
      throw new Error(`版本事务组件不匹配：${tx.component}`)
    }
    if (tx.type === 'version.update') {
      if (tx.component !== component.id) throw new Error(`版本状态事务组件不匹配：${tx.component}`)
      if (tx.status !== 'released' && tx.status !== 'eos') throw new Error(`未知版本状态：${tx.status}`)
      const known = component.versions.includes(tx.version)
      const pending = txs.some(other => other.type === 'version.add'
        && bumpVersion(component.currentVersion, other.level) === tx.version)
      if (!known && !pending) throw new Error(`版本不存在：${tx.version}`)
      if (tx.status === 'released' && stateOf(component, tx.version) === 'released') {
        throw new Error(`${tx.version} 已经发行`)
      }
    }
    if (tx.type === 'version.delete') {
      if (tx.component !== component.id) throw new Error(`版本删除事务组件不匹配：${tx.component}`)
      if (!component.versions.includes(tx.version)) throw new Error(`版本不存在：${tx.version}`)
      if (tx.version === component.currentVersion) throw new Error('不能删除当前版本')
      if (stateOf(component, tx.version) === 'released') throw new Error(`已发行版本不能删除：${tx.version}`)
    }
    if (tx.type === 'dependency.update' && !component.dependencies.some(d => d.component === tx.dependency)) {
      throw new Error(`组件引用不存在：${tx.dependency}`)
    }
  }

  const bumps = txs.filter(tx => tx.type === 'version.add')
  if (bumps.length === 0) throw new Error('议题缺少 version.add 事务')
  if (bumps.length > 1) throw new Error('同一议题只允许一个 version.add')

  const level = (bumps[0] as { level: Level }).level
  const touchesSpec = txs.some(tx => tx.type.startsWith(SPEC_PREFIX))
  const prototyping = component.currentVersion.startsWith('0.0.')
  if (touchesSpec && level === 'patch' && !prototyping) {
    throw new Error('含规格变更的议题不能递增 patch')
  }
}

export function stateOf(component: Component, version: string): VersionStatus {
  return component.versionStates.find(state => state.version === version)?.status ?? 'development'
}
