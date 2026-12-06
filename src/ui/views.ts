/** 只读树视图：组件、规格、议题。详情由 webview 面板渲染。 */
import * as vscode from 'vscode'
import type { Issue, Spec } from '../core/model.ts'
import { stateOf } from '../core/model.ts'
import { activeVersionOf } from '../core/state.ts'
import { effectiveStatus, isGodCase, loadCases } from '../core/cases.ts'

const CASE_LABELS = { none: '未实现', implemented: '已实现', passing: '通过', failing: '失败' } as const

function trackedSpecs(root: string): Set<string> {
  return new Set(loadCases(root).flatMap(item => item.specs))
}

import { listIssues, loadComponents, loadIssue, loadSpecs, loadTransactions } from '../core/store.ts'

const LABELS: Record<Issue['status'], string> = {
  editing: '修改中',
  pending: '评审中',
  closing: '待关闭',
  resolved: '已关闭',
  rejected: '已拒绝',
}

const VERSION_LABELS = { development: '开发中', released: '已发行', eos: 'EOS' } as const
const labelOf = (status: keyof typeof VERSION_LABELS): string => VERSION_LABELS[status]

export class BqcNode extends vscode.TreeItem {
  constructor(
    label: string,
    readonly kind: 'component' | 'version' | 'spec' | 'case' | 'issue' | 'tx',
    readonly payload: string,
    collapsible = vscode.TreeItemCollapsibleState.None,
  ) {
    super(label, collapsible)
    // 单击行即打开详情；展开与收起由左侧箭头负责。
    this.command = { command: 'bqc.openDetail', title: '查看详情', arguments: [this] }
  }
}

function specNode(specs: readonly Spec[], spec: Spec, componentId: string, tracked: boolean): BqcNode {
  const hasChildren = specs.some(s => s.parent === spec.path)
  const node = new BqcNode(
    spec.title,
    'spec',
    `${componentId}|${spec.path}`,
    hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
  )
  node.description = spec.path
  node.tooltip = spec.body
  node.iconPath = new vscode.ThemeIcon(
    tracked ? 'circle-filled' : 'circle-outline',
    new vscode.ThemeColor(tracked ? 'charts.green' : 'charts.yellow'),
  )
  return node
}

class RefreshableTree implements vscode.TreeDataProvider<BqcNode> {
  protected readonly changed = new vscode.EventEmitter<void>()
  readonly onDidChangeTreeData = this.changed.event
  constructor(protected readonly root: () => string | undefined) {}
  refresh(): void { this.changed.fire() }
  getTreeItem(element: BqcNode): vscode.TreeItem { return element }
  getChildren(element?: BqcNode): BqcNode[] { return this.children(element) }
  protected children(_element?: BqcNode): BqcNode[] { return [] }
}

export class ComponentTree extends RefreshableTree {
  protected children(element?: BqcNode): BqcNode[] {
    const root = this.root()
    if (!root) return []
    const components = loadComponents(root)
    if (!element) {
      return components.map(c => {
        const active = activeVersionOf(root, c)
        const node = new BqcNode(c.name, 'component', c.id, vscode.TreeItemCollapsibleState.Collapsed)
        node.description = `${active} · ${labelOf(stateOf(c, active))}`
        node.contextValue = 'bqc.component'
        return node
      })
    }
    if (element.kind !== 'component') return []
    const component = components.find(c => c.id === element.payload)
    if (!component) return []
    const active = activeVersionOf(root, component)
    const node = new BqcNode(active, 'version', component.id)
    node.description = `活跃版本 · ${labelOf(stateOf(component, active))}`
    node.contextValue = 'bqc.version'
    return [node]
  }
}

export class SpecTree extends RefreshableTree {
  protected children(element?: BqcNode): BqcNode[] {
    const root = this.root()
    if (!root) return []
    const components = loadComponents(root)
    if (!element) {
      return components.map(c => new BqcNode(c.name, 'component', c.id, vscode.TreeItemCollapsibleState.Expanded))
    }
    if (element.kind === 'component') {
      const component = components.find(c => c.id === element.payload)
      if (!component) return []
      const specs = loadSpecs(root, component.id, activeVersionOf(root, component))
      const tracked = trackedSpecs(root)
      return specs.filter(s => s.parent === null).map(s => specNode(specs, s, component.id, tracked.has(s.path)))
    }
    if (element.kind === 'spec') {
      const [componentId, specPath] = element.payload.split('|')
      const component = components.find(c => c.id === componentId)
      if (!component) return []
      const specs = loadSpecs(root, component.id, activeVersionOf(root, component))
      const tracked = trackedSpecs(root)
      return specs.filter(s => s.parent === specPath).map(s => specNode(specs, s, component.id, tracked.has(s.path)))
    }
    return []
  }
}

export class CaseList extends RefreshableTree {
  getTreeItem(element: BqcNode): vscode.TreeItem {
    if (element.kind === 'case') {
      const root = this.root()
      const item = root ? loadCases(root).find(entry => entry.id === element.payload) : undefined
      if (root && item) {
        const effective = effectiveStatus(root, item)
        const label = effective.stale ? '已过期' : CASE_LABELS[effective.status]
        element.description = isGodCase(item) ? `${label} · 多规格` : label
      }
    }
    return element
  }

  protected children(): BqcNode[] {
    const root = this.root()
    if (!root) return []
    return loadCases(root)
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(item => new BqcNode(item.title, 'case', item.id))
  }
}

export class IssueTree extends RefreshableTree {
  getTreeItem(element: BqcNode): vscode.TreeItem {
    if (element.kind === 'issue') {
      const issue = listIssues(this.root() ?? '').find(i => i.id === element.payload)
      element.description = issue ? LABELS[issue.status] : undefined
      element.contextValue = issue?.status === 'closing' ? 'bqc.issue.closing' : 'bqc.issue'
    }
    return element
  }

  protected children(element?: BqcNode): BqcNode[] {
    const root = this.root()
    if (!root) return []
    if (!element) {
      const order: Record<Issue['status'], number> = { closing: 0, pending: 1, editing: 2, resolved: 3, rejected: 4 }
      return listIssues(root)
        .sort((a, b) => order[a.status] - order[b.status] || a.id.localeCompare(b.id))
        .map(i => new BqcNode(i.title, 'issue', i.id, vscode.TreeItemCollapsibleState.Collapsed))
    }
    if (element.kind !== 'issue') return []
    const issue = loadIssue(root, element.payload)
    return loadTransactions(root, issue).map(tx => {
      const node = new BqcNode(`${tx.node}.${tx.action}`, 'tx', `${issue.id}|${tx.id}`)
      node.description = tx.id
      return node
    })
  }
}


