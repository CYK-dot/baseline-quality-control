/** 事务：节点上的 modify / delete，modify 可一次改多个字段。 */
import { parseVersion } from './model.ts'
import type { Case } from './cases.ts'
import type { Spec } from './model.ts'
import { FIELDS, cloneDraft, nodeExists, nodeId, parseNode, readField, removeNode, writeField, type Draft, type FieldSpec, type NodeRef } from './nodes.ts'

export interface Tx {
  id: string
  node: string
  action: 'modify' | 'delete'
  fields?: Record<string, unknown>
  note?: string
}

export interface ApplyResult {
  draft: Draft
  version: string
}

function requireFieldSpec(type: NodeRef['type'], field: string): FieldSpec {
  const spec = FIELDS[type][field]
  if (!spec) throw new Error(`${type} 不支持字段 ${field}`)
  if (spec.readonly) throw new Error(`${type}.${field} 只读`)
  return spec
}

function checkShape(spec: FieldSpec, field: string, value: unknown): void {
  if (spec.shape === 'single' && Array.isArray(value)) throw new Error(`字段 ${field} 是单值，不能给数组`)
  if (spec.shape === 'multi' && !Array.isArray(value)) throw new Error(`字段 ${field} 是多值，必须是数组`)
}

/** 执行前：地址、节点、字段与形状。 */
export function validateShape(txs: readonly Tx[], draft: Draft): void {
  const ids = new Set<string>()
  for (const tx of txs) {
    if (ids.has(tx.id)) throw new Error(`事务 id 重复：${tx.id}`)
    ids.add(tx.id)
    const ref = parseNode(tx.node)
    if (tx.action === 'delete') {
      if (!nodeExists(draft, ref)) throw new Error(`节点不存在：${tx.node}`)
      continue
    }
    if (!tx.fields || Object.keys(tx.fields).length === 0) throw new Error(`事务 ${tx.id} 没有字段`)
    for (const [field, value] of Object.entries(tx.fields)) {
      checkShape(requireFieldSpec(ref.type, field), field, value)
    }
  }
}

/** 顺序执行，返回执行后的草稿与各事务的 before/after。 */
export function applyTxs(txs: readonly Tx[], base: Draft): { draft: Draft; snapshots: { tx: Tx; before: Record<string, unknown>; after: Record<string, unknown> }[] } {
  const draft = cloneDraft(base)
  const snapshots: { tx: Tx; before: Record<string, unknown>; after: Record<string, unknown> }[] = []

  for (const tx of txs) {
    const ref = parseNode(tx.node)
    const before: Record<string, unknown> = {}
    const after: Record<string, unknown> = {}
    if (tx.action === 'modify') {
      for (const [field, value] of Object.entries(tx.fields ?? {})) {
        before[field] = readField(draft, ref, field)
        after[field] = value
        writeField(draft, ref, field, value)
      }
    } else {
      for (const field of Object.keys(FIELDS[ref.type])) before[field] = readField(draft, ref, field)
      removeNode(draft, ref)
    }
    snapshots.push({ tx, before, after })
  }

  return { draft, snapshots }
}

/** 执行后：必填、树一致性、版本与用例约束。 */
export function validateInvariants(draft: Draft, baseVersion?: string): void {
  const { component, specs, cases } = draft

  if (!component.name) throw new Error('组件名称不能为空')
  const versions = component.versions
  if (versions.length === 0) throw new Error('组件至少保留一个版本')
  const seen = new Set<string>()
  for (const version of versions) {
    if (seen.has(version)) throw new Error(`版本重复：${version}`)
    seen.add(version)
    parseVersion(version)
  }
  const highest = versions.slice().sort((a, b) => (parseVersion(a)[0] - parseVersion(b)[0]) || (parseVersion(a)[1] - parseVersion(b)[1]) || (parseVersion(a)[2] - parseVersion(b)[2])).at(-1)!
  if (baseVersion && !versions.includes(baseVersion)) throw new Error(`基线版本已不存在：${baseVersion}`)
  component.currentVersion = highest

  const paths = new Set(specs.map(spec => spec.path))
  const rootPath = component.id
  for (const spec of specs) {
    if (!spec.title) throw new Error(`规格缺少标题：${spec.path}`)
    if (spec.path !== rootPath && !spec.path.startsWith(`${rootPath}/`)) {
      throw new Error(`规格路径必须以 ${rootPath}/ 开头：${spec.path}`)
    }
    if (spec.parent && !paths.has(spec.parent)) throw new Error(`父规格不存在：${spec.path} → ${spec.parent}`)
    if (spec.path === rootPath && spec.parent) throw new Error('根规格不能有父节点')
    if (spec.path !== rootPath && !spec.parent) throw new Error(`非根规格必须有父节点：${spec.path}`)
  }

  const caseIds = new Set<string>()
  for (const item of cases) {
    if (caseIds.has(item.id)) throw new Error(`用例 id 重复：${item.id}`)
    caseIds.add(item.id)
    if (!item.title) throw new Error(`用例缺少标题：${item.id}`)
    if (!item.ref) throw new Error(`用例缺少测试位置：${item.id}`)
    if (!item.specs || item.specs.length === 0) throw new Error(`用例必须绑定至少一个规格：${item.id}`)
    const owners = new Set<string>()
    for (const specPath of item.specs) {
      if (!paths.has(specPath)) throw new Error(`用例绑定的规格不存在：${specPath}`)
      owners.add(specPath.split('/')[0]!)
    }
    if (owners.size > 1) throw new Error(`用例不能跨组件绑定：${item.id}`)
  }
}

/** 一次性校验：形状 + 执行 + 不变量。 */
export function validateAndApply(txs: readonly Tx[], base: Draft, baseVersion?: string): ApplyResult {
  validateShape(txs, base)
  const { draft, snapshots } = applyTxs(txs, base)
  validateInvariants(draft, baseVersion)
  return { draft, version: draft.component.currentVersion }
}

export function snapshotsOf(txs: readonly Tx[], base: Draft): { tx: Tx; before: Record<string, unknown>; after: Record<string, unknown> }[] {
  return applyTxs(txs, base).snapshots
}

export type { Case, Spec }
export { nodeId }
