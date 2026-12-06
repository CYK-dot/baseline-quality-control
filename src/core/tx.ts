/** 事务：两棵树共用一套寻址，名字为 路径.字段.动作。 */
import type { Component, Level, Spec } from './model.ts'
import type { Case } from './cases.ts'
import { bumpVersion, lastSegment, parentPath, specByPath, stateOf } from './model.ts'
import { assertName } from './address.ts'

export type TxTree = 'spec' | 'component' | 'case'
export type TxAction = 'add' | 'modify' | 'delete'

export interface Tx {
  id: string
  tree: TxTree
  path: string
  action: TxAction
  field?: string
  value?: string | null
  payload?: string
  /** 旧格式事务的字段，仅供已归档议题展示 */
  type?: string
  [key: string]: unknown
}

const ACTIONS = { add: '新增', modify: '修改', delete: '删除' } as const

/** 议题树与面板用的短标签：中文动作 + 省略组件前缀的路径。 */
export function txLabel(tx: Tx): { label: string; detail: string } {
  if (tx.type && !tx.action) return { label: tx.type, detail: '旧格式' }
  const version = /^[^.]+\.version\/(.+)$/.exec(tx.path)
  if (tx.tree === 'component') {
    if (version && tx.action === 'add') return { label: `递增版本 ${version[1]}`, detail: String(tx.value ?? '') }
    if (version && tx.action === 'delete') return { label: `删除版本 ${version[1]}`, detail: '' }
    if (version && tx.field === 'status') return { label: `修改版本 ${version[1]} 状态`, detail: String(tx.value ?? '') }
    const dependency = /^[^.]+\.dependency\/(.+)$/.exec(tx.path)
    if (dependency) return { label: `修改引用 ${dependency[1]}`, detail: `→ ${String(tx.value ?? '')}` }
    return { label: `${ACTIONS[tx.action]}组件`, detail: tx.field ?? '' }
  }
  const shortPath = tx.path.replace(/^(?:spec|component)\./, '').replace(/^[^/]+\//, '')
  return { label: `${ACTIONS[tx.action]} ${shortPath}`, detail: tx.field ?? '' }
}

/** 事务的可读名称：路径.字段.动作，例如 bqc/ui/release.body.modify。 */
export function txName(tx: Tx): string {
  if (tx.type && !tx.action) return tx.type
  const full = tx.path?.startsWith(`${tx.tree}.`) ? tx.path : `${tx.tree}.${tx.path}`
  return [full, tx.field, tx.action].filter(Boolean).join('.')
}

function isLegacy(tx: Tx): boolean {
  return tx.action === undefined
}

function splitComponentPath(component: Component, path: string): { node: 'component' | 'version' | 'dependency'; id?: string } {
  if (path === component.id) return { node: 'component' }
  const match = /^([^.]+)\.(version|dependency)\/(.+)$/.exec(path)
  if (!match || match[1] !== component.id) throw new Error(`组件树路径无效：${path}`)
  const kind = match[2]
  const id = match[3]
  if (kind === 'version') return { node: 'version', id }
  if (kind === 'dependency') return { node: 'dependency', id }
  throw new Error(`组件树路径无效：${path}`)
}

function repath(specs: Spec[], path: string): void {
  const node = specByPath(specs, path)
  if (!node) return
  for (const child of specs.filter(item => item.parent === path)) {
    child.path = `${path}/${lastSegment(child.path)}`
    repath(specs, child.path)
  }
}

/** 提交时校验：未注册的事务、字段、目标与版本规则。 */
export function validateTxs(
  txs: readonly Tx[],
  component: Component,
  specs: readonly Spec[] = [],
  cases: readonly Case[] = [],
): void {
  const list = txs.map(tx => ({ ...tx, path: (tx.path ?? '').replace(/^(?:spec|component|case)\./, '') }))
  const ids = new Set<string>()
  let versionAdds = 0
  let touchesSpec = false

  for (const tx of list) {
    if (ids.has(tx.id)) throw new Error(`事务 id 重复：${tx.id}`)
    ids.add(tx.id)
    if (isLegacy(tx)) throw new Error(`事务 ${tx.id} 是旧格式，请按 路径.字段.动作 重写`)
    if (tx.tree === 'spec') touchesSpec = true
  }

  let pendingVersion: string | undefined
  const draft = structuredClone(component) as Component
  const specDraft: Spec[] = structuredClone(specs) as Spec[]
  const caseDraft: Case[] = structuredClone(cases) as Case[]

  for (const tx of list) {
    if (tx.tree === 'case') {
      validateCaseTx(caseDraft, tx, specDraft, component)
      continue
    }
    if (tx.tree === 'spec') {
      validateSpecTx(specDraft, tx)
      continue
    }
    if (tx.action === 'add' && tx.path.startsWith(`${component.id}.version/`)) {
      versionAdds += 1
      const target = tx.path.slice(`${component.id}.version/`.length)
      const level = String(tx.value ?? '')
      if (!['major', 'minor', 'patch'].includes(level)) throw new Error(`未知递增级别：${level}`)
      const expected = bumpVersion(component.currentVersion, level as Level)
      if (target !== expected) throw new Error(`版本号应为 ${expected}，实际 ${target}`)
      if (component.versions.includes(target)) throw new Error(`版本已存在：${target}`)
      pendingVersion = target
      continue
    }
    const node = splitComponentPath(component, tx.path)
    if (node.node === 'version') {
      const exists = component.versions.includes(node.id!) || node.id === pendingVersion
      if (!exists) throw new Error(`版本不存在：${node.id}`)
      if (tx.action === 'delete') {
        if (node.id === component.currentVersion) throw new Error('不能删除当前版本')
        if (stateOf(component, node.id!) === 'released') throw new Error(`已发行版本不能删除：${node.id}`)
      } else if (tx.action === 'modify' && tx.field === 'status') {
        if (tx.value !== 'released' && tx.value !== 'eos') throw new Error(`未知版本状态：${String(tx.value)}`)
        if (tx.value === 'released' && stateOf(component, node.id!) === 'released') {
          throw new Error(`${node.id} 已经发行`)
        }
      } else {
        throw new Error(`版本节点不支持 ${tx.action}${tx.field ? `.${tx.field}` : ''}`)
      }
      continue
    }
    if (node.node === 'dependency') {
      const dep = component.dependencies.find(item => item.component === node.id)
      if (!dep) throw new Error(`组件引用不存在：${node.id}`)
      if (tx.action !== 'modify' || tx.field !== 'version') throw new Error('引用只支持修改 version')
      if (typeof tx.value !== 'string' || !tx.value) throw new Error('缺少目标版本')
      continue
    }
    if (tx.action !== 'modify' || tx.field !== 'name') throw new Error('组件本身只支持修改 name')
    draft.name = String(tx.value ?? draft.name)
  }

  if (versionAdds === 0) throw new Error('议题缺少版本递增事务')
  if (versionAdds > 1) throw new Error('同一议题只允许一次版本递增')
  const prototyping = component.currentVersion.startsWith('0.0.')
  if (touchesSpec && !prototyping && txs.some(tx => tx.tree === 'component' && tx.action === 'add')) {
    const level = String(txs.find(tx => tx.tree === 'component' && tx.action === 'add')?.value ?? '')
    if (level === 'patch') throw new Error('含规格变更的议题不能递增 patch')
  }
}

function validateSpecTx(specs: Spec[], tx: Tx): void {
  if (tx.action === 'add') {
    if (specByPath(specs, tx.path)) throw new Error(`规格已存在：${tx.path}`)
    const parent = parentPath(tx.path)
    if (!parent) throw new Error('规格路径缺少父级')
    if (!tx.payload) throw new Error(`新增规格 ${tx.path} 缺少正文`)
    specs.push({ parent, path: tx.path, title: String(tx.value ?? lastSegment(tx.path)), body: '' })
    return
  }
  const node = specByPath(specs, tx.path)
  if (!node) throw new Error(`规格不存在：${tx.path}`)
  if (tx.action === 'delete') {
    if (specs.some(item => item.parent === tx.path)) throw new Error(`存在子规格，需先处理：${tx.path}`)
    specs.splice(specs.indexOf(node), 1)
    return
  }
  if (tx.field === 'body') {
    if (!tx.payload) throw new Error('修改正文缺少 payload')
    return
  }
  if (tx.field === 'title') {
    if (typeof tx.value !== 'string' || !tx.value) throw new Error('修改标题缺少值')
    return
  }
  if (tx.field === 'parent') {
    const target = tx.value
    if (target === null) {
      if (parentPath(tx.path) !== null) throw new Error('只有根规格可以移动到根级')
      return
    }
    if (typeof target !== 'string' || !specByPath(specs, target)) throw new Error(`父规格不存在：${String(target)}`)
    if (target === tx.path || target.startsWith(`${tx.path}/`)) throw new Error('移动会形成环')
    return
  }
  throw new Error(`规格不支持字段 ${String(tx.field)}`)
}

function validateCaseTx(cases: Case[], tx: Tx, specs: readonly Spec[], component: Component): void {
  if (!tx.path.startsWith(`${component.id}/`)) throw new Error(`用例路径必须以 ${component.id}/ 开头`)
  assertName(tx.path.slice(component.id.length + 1), '用例')
  const raw = tx as Record<string, unknown>
  const specPath = (value: unknown): string => String(value ?? '').replace(/^spec\./, '')
  const requireSpec = (value: unknown): string => {
    const path = specPath(value)
    if (!specByPath(specs, path)) throw new Error(`规格不存在：${path}`)
    return path
  }

  if (tx.action === 'add') {
    if (cases.some(item => item.path === tx.path)) throw new Error(`用例已存在：${tx.path}`)
    const spec = requireSpec(raw.spec)
    const title = String(raw.title ?? '')
    const ref = String(raw.ref ?? '')
    if (!title) throw new Error('缺少用例标题')
    if (!ref) throw new Error('缺少测试代码位置')
    cases.push({ path: tx.path, spec, title, ref, status: 'none' })
    return
  }

  const item = cases.find(entry => entry.path === tx.path)
  if (!item) throw new Error(`用例不存在：${tx.path}`)

  if (tx.action === 'delete') {
    if (typeof tx.value !== 'string' || !tx.value) throw new Error('删除用例必须给出理由')
    cases.splice(cases.indexOf(item), 1)
    return
  }

  if (tx.field === 'spec') {
    item.spec = requireSpec(tx.value)
  } else if (tx.field === 'title') {
    if (typeof tx.value !== 'string' || !tx.value) throw new Error('修改标题缺少值')
    item.title = tx.value
  } else if (tx.field === 'ref') {
    if (typeof tx.value !== 'string' || !tx.value) throw new Error('修改测试位置缺少值')
    item.ref = tx.value
  } else {
    throw new Error(`用例不支持字段 ${String(tx.field)}`)
  }
}

export interface ApplyResult {
  component: Component
  specs: Spec[]
  cases: Case[]
  version: string
  removed: string[]
  releases: boolean
}

/** 执行事务，返回新的规格树、用例与版本结果。 */
export function applyTxs(
  component: Component,
  specs: readonly Spec[],
  cases: readonly Case[],
  txs: readonly Tx[],
  readPayload: (relativePath: string) => string,
): ApplyResult {
  const list = txs.map(tx => ({ ...tx, path: (tx.path ?? '').replace(/^(?:spec|component|case)\./, '') }))
  const nextSpecs = structuredClone(specs) as Spec[]
  const nextCases = structuredClone(cases) as Case[]
  const next = structuredClone(component) as Component
  const removed: string[] = []
  let releases = false
  let version = component.currentVersion

  for (const tx of list) {
    if (tx.tree === 'case') {
      if (tx.action === 'add') {
        nextCases.push({
          path: tx.path,
          spec: String((tx as Record<string, unknown>).spec ?? '').replace(/^spec\./, ''),
          title: String((tx as Record<string, unknown>).title ?? ''),
          ref: String((tx as Record<string, unknown>).ref ?? ''),
          status: 'none',
        })
      } else if (tx.action === 'delete') {
        nextCases.splice(nextCases.findIndex(item => item.path === tx.path), 1)
      } else {
        const item = nextCases.find(entry => entry.path === tx.path)!
        if (tx.field === 'spec') item.spec = String(tx.value).replace(/^spec\./, '')
        if (tx.field === 'title') item.title = String(tx.value)
        if (tx.field === 'ref') item.ref = String(tx.value)
      }
      continue
    }
    if (tx.tree === 'spec') {
      if (tx.action === 'add') {
        const parent = parentPath(tx.path)!
        nextSpecs.push({
          parent,
          path: tx.path,
          title: String(tx.value ?? lastSegment(tx.path)),
          body: readPayload(tx.payload!),
        })
      } else if (tx.action === 'delete') {
        nextSpecs.splice(nextSpecs.findIndex(item => item.path === tx.path), 1)
      } else if (tx.field === 'body') {
        nextSpecs.find(item => item.path === tx.path)!.body = readPayload(tx.payload!)
      } else if (tx.field === 'title') {
        nextSpecs.find(item => item.path === tx.path)!.title = String(tx.value)
      } else if (tx.field === 'parent') {
        const node = nextSpecs.find(item => item.path === tx.path)!
        node.parent = tx.value === null ? null : String(tx.value)
        if (node.parent) node.path = `${node.parent}/${lastSegment(node.path)}`
        repath(nextSpecs, node.path)
      }
      continue
    }

    if (tx.action === 'add' && tx.path.includes('.version/')) {
      version = tx.path.slice(`${component.id}.version/`.length)
      next.currentVersion = version
      next.versions = [...new Set([...next.versions, version])].sort()
      continue
    }
    const node = splitComponentPath(component, tx.path)
    if (node.node === 'version') {
      if (tx.action === 'delete') {
        next.versions = next.versions.filter(item => item !== node.id)
        next.versionStates = next.versionStates.filter(item => item.version !== node.id)
        removed.push(node.id!)
      } else {
        releases = releases || tx.value === 'released'
        next.versionStates = [
          ...next.versionStates.filter(item => item.version !== node.id),
          { version: node.id!, status: tx.value as 'released' | 'eos' },
        ]
      }
      continue
    }
    if (node.node === 'dependency') {
      const dep = next.dependencies.find(item => item.component === node.id)
      if (dep) dep.version = String(tx.value)
      continue
    }
    next.name = String(tx.value ?? next.name)
  }

  return { component: next, specs: nextSpecs, cases: nextCases, version, removed, releases }
}
