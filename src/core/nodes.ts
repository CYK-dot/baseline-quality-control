/** 三种节点：规格、组件、用例。版本与子组件是组件的字段值。 */
import type { Case } from './cases.ts'
import type { Component, Spec } from './model.ts'

export type NodeType = 'spec' | 'component' | 'case'
export type Action = 'modify' | 'delete'

export interface NodeRef {
  type: NodeType
  /** spec 为规格路径；component 为组件 id；case 为用例 id */
  path: string
}

export function parseNode(address: string): NodeRef {
  const text = address.trim()
  if (text.startsWith('spec.')) return { type: 'spec', path: text.slice(5) }
  if (text.startsWith('component.')) return { type: 'component', path: text.slice(10) }
  if (text.startsWith('case.')) return { type: 'case', path: text.slice(5) }
  throw new Error(`无法识别的节点地址：${address}`)
}

export function nodeId(ref: NodeRef): string {
  return `${ref.type}.${ref.path}`
}

export interface FieldSpec {
  shape: 'single' | 'multi'
  required?: boolean
  readonly?: boolean
}

export const FIELDS: Record<NodeType, Record<string, FieldSpec>> = {
  spec: {
    title: { shape: 'single', required: true },
    body: { shape: 'single' },
    children: { shape: 'multi' },
  },
  component: {
    name: { shape: 'single', required: true },
    versions: { shape: 'multi' },
    'sub-components': { shape: 'multi' },
  },
  case: {
    title: { shape: 'single', required: true },
    ref: { shape: 'single', required: true },
    specs: { shape: 'multi', required: true },
    status: { shape: 'single', readonly: true },
  },
}

export interface Draft {
  component: Component
  specs: Spec[]
  cases: Case[]
}

export function cloneDraft(draft: Draft): Draft {
  return structuredClone(draft) as Draft
}

export function nodeExists(draft: Draft, ref: NodeRef): boolean {
  if (ref.type === 'spec') return draft.specs.some(spec => spec.path === ref.path)
  if (ref.type === 'component') return draft.component.id === ref.path
  return draft.cases.some(item => item.id === ref.path)
}

/** 字段当前值；spec.children 与 case.specs 以数组形式返回。 */
export function readField(draft: Draft, ref: NodeRef, field: string): unknown {
  if (ref.type === 'spec') {
    const spec = draft.specs.find(item => item.path === ref.path)
    if (!spec) return undefined
    if (field === 'title') return spec.title
    if (field === 'body') return spec.body
    if (field === 'children') return draft.specs.filter(item => item.parent === ref.path).map(item => item.path).sort()
    return undefined
  }
  if (ref.type === 'component') {
    if (field === 'name') return draft.component.name
    if (field === 'versions') return draft.component.versions
    if (field === 'sub-components') return draft.component.dependencies.map(dep => `${dep.component}@${dep.version}`).sort()
    return undefined
  }
  const item = draft.cases.find(entry => entry.id === ref.path)
  if (!item) return undefined
  if (field === 'title') return item.title
  if (field === 'ref') return item.ref
  if (field === 'specs') return item.specs
  if (field === 'status') return item.status
  return undefined
}

export function writeField(draft: Draft, ref: NodeRef, field: string, value: unknown): void {
  if (ref.type === 'spec') {
    const spec = draft.specs.find(item => item.path === ref.path)
    if (!spec) throw new Error(`规格不存在：${ref.path}`)
    if (field === 'title') { spec.title = String(value); return }
    if (field === 'body') { spec.body = String(value ?? ''); return }
    if (field === 'children') {
      const paths = (value as string[]).slice()
      for (const path of paths) {
        if (draft.specs.some(item => item.path === path)) continue
        draft.specs.push({ parent: ref.path, path, title: '', body: '' })
      }
      for (const spec2 of draft.specs) {
        if (spec2.parent === ref.path && !paths.includes(spec2.path)) spec2.parent = null
      }
      return
    }
    throw new Error(`规格不支持字段 ${field}`)
  }

  if (ref.type === 'component') {
    if (field === 'name') { draft.component.name = String(value); return }
    if (field === 'versions') {
      const list = value as { version: string; status?: string; commit?: string }[]
      draft.component.versions = list.map(item => item.version)
      draft.component.versionStates = list.map(item => ({
        version: item.version,
        status: (item.status ?? 'development') as 'development' | 'released' | 'eos',
        ...(item.commit ? { commit: item.commit } : {}),
      }))
      return
    }
    if (field === 'sub-components') {
      draft.component.dependencies = (value as string[]).map(text => {
        const [component, version] = text.split('@')
        return { component: component!, version: version ?? '' }
      })
      return
    }
    throw new Error(`组件不支持字段 ${field}`)
  }

  let item = draft.cases.find(entry => entry.id === ref.path)
  if (!item) {
    item = { id: ref.path, title: '', ref: '', specs: [], status: 'none' }
    draft.cases.push(item)
  }
  if (field === 'status') throw new Error('用例状态只能通过 case_report 刷新')
  if (field === 'title') { item.title = String(value); return }
  if (field === 'ref') { item.ref = String(value); return }
  if (field === 'specs') { item.specs = (value as string[]).slice(); return }
  throw new Error(`用例不支持字段 ${field}`)
}

/** 删除节点：规格同时从父节点 children 摘除；组件不可删除。 */
export function removeNode(draft: Draft, ref: NodeRef): void {
  if (ref.type === 'component') throw new Error('组件不可删除')
  if (ref.type === 'spec') {
    if (draft.specs.some(item => item.parent === ref.path)) throw new Error('存在子规格，需先处理')
    draft.specs = draft.specs.filter(item => item.path !== ref.path)
    return
  }
  draft.cases = draft.cases.filter(item => item.id !== ref.path)
}
