/** 只读界面：三棵树与详情页（虚拟 markdown 文档，不引入 webview）。 */
import * as vscode from 'vscode'
import type { Issue, Spec } from '../core/model.ts'
import { listIssues, loadComponents, loadIssue, loadSpecs, loadTransactions } from '../core/store.ts'

const LABELS: Record<Issue['status'], string> = {
  editing: '编辑中',
  pending: '评审中',
  closing: '待关闭',
  resolved: '已关闭',
  rejected: '已拒绝',
}

export class BqcNode extends vscode.TreeItem {
  constructor(
    label: string,
    readonly kind: 'component' | 'version' | 'spec' | 'issue' | 'tx',
    readonly payload: string,
    collapsible = vscode.TreeItemCollapsibleState.None,
  ) {
    super(label, collapsible)
  }
}

function specNode(specs: readonly Spec[], spec: Spec, componentId: string): BqcNode {
  const hasChildren = specs.some(s => s.parent === spec.id)
  const node = new BqcNode(
    spec.title,
    'spec',
    `${componentId}|${spec.id}`,
    hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
  )
  node.description = spec.path
  node.tooltip = spec.body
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
      return components.map(c => new BqcNode(c.name, 'component', c.id, vscode.TreeItemCollapsibleState.Collapsed))
    }
    if (element.kind !== 'component') return []
    const component = components.find(c => c.id === element.payload)
    if (!component) return []
    return component.versions.slice().reverse().map(v => {
      const node = new BqcNode(v, 'version', component.id)
      node.description = v === component.currentVersion ? '当前版本' : undefined
      return node
    })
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
      const specs = loadSpecs(root, component.id, component.currentVersion)
      return specs.filter(s => s.parent === null).map(s => specNode(specs, s, component.id))
    }
    if (element.kind === 'spec') {
      const [componentId, specId] = element.payload.split('|')
      const component = components.find(c => c.id === componentId)
      if (!component) return []
      const specs = loadSpecs(root, component.id, component.currentVersion)
      return specs.filter(s => s.parent === specId).map(s => specNode(specs, s, component.id))
    }
    return []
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
      const node = new BqcNode(tx.type, 'tx', `${issue.id}|${tx.id}`)
      node.description = tx.id
      return node
    })
  }
}

export function detailUri(node: BqcNode): vscode.Uri {
  if (node.kind === 'spec') {
    const [componentId, specId] = node.payload.split('|')
    return vscode.Uri.parse(`bqc:/spec/${encodeURIComponent(componentId ?? '')}/${encodeURIComponent(specId ?? '')}.md`)
  }
  if (node.kind === 'issue' || node.kind === 'tx') {
    const issueId = node.payload.split('|')[0]
    return vscode.Uri.parse(`bqc:/issue/${encodeURIComponent(issueId ?? '')}.md`)
  }
  return vscode.Uri.parse(`bqc:/component/${encodeURIComponent(node.payload)}.md`)
}

export async function openDetail(node: BqcNode): Promise<void> {
  const doc = await vscode.workspace.openTextDocument(detailUri(node))
  await vscode.window.showTextDocument(doc, { preview: false })
}

function renderComponent(root: string, id: string): string {
  const component = loadComponents(root).find(c => c.id === id)
  if (!component) return '# 组件不存在'
  const specs = loadSpecs(root, component.id, component.currentVersion)
  return [
    `# ${component.name}`,
    '',
    `- ID：\`${component.id}\``,
    `- 当前版本：${component.currentVersion}`,
    `- 全部版本：${component.versions.join('、') || '无'}`,
    `- 规格数量：${specs.length}`,
    '',
    '## 组件引用',
    '',
    component.dependencies.length === 0
      ? '无'
      : component.dependencies.map(d => `- ${d.component} @ ${d.version}`).join('\n'),
    '',
    '## 规格',
    '',
    specs.length === 0 ? '无' : specs.map(s => `- \`${s.path}\` — ${s.title}`).join('\n'),
  ].join('\n')
}

function renderSpec(root: string, key: string): string {
  const [componentId, specId] = key.split('|')
  const component = loadComponents(root).find(c => c.id === componentId)
  if (!component) return '# 组件不存在'
  const specs = loadSpecs(root, component.id, component.currentVersion)
  const spec = specs.find(s => s.id === specId)
  if (!spec) return '# 规格不存在'
  const parent = specs.find(s => s.id === spec.parent)
  const children = specs.filter(s => s.parent === spec.id)
  return [
    `# ${spec.title}`,
    '',
    `- 规格 ID：\`${spec.id}\``,
    `- 路径：\`${spec.path}\``,
    `- 所属组件：${component.name} ${component.currentVersion}`,
    `- 父规格：${parent ? parent.path : '无'}`,
    `- 子规格：${children.length === 0 ? '无' : children.map(c => c.path).join('、')}`,
    '',
    '## 承诺',
    '',
    spec.body || '_未填写_',
  ].join('\n')
}

function renderIssue(root: string, id: string): string {
  const issue = loadIssue(root, id)
  const transactions = loadTransactions(root, issue)
  const lines = [
    `# ${issue.title}`,
    '',
    `- 议题：\`${issue.id}\``,
    `- 状态：${LABELS[issue.status]}`,
    `- 组件：${issue.component} @ ${issue.baseVersion}`,
    `- 事务数：${transactions.length}`,
  ]
  if (issue.closeSummary) lines.push(`- 关闭说明：${issue.closeSummary}`)
  if (issue.rejection) lines.push(`- 上次打回：${issue.rejection.reason}`)

  lines.push('', '## 事务', '')
  if (transactions.length === 0) lines.push('_无事务_')
  for (const tx of transactions) {
    const detail = tx.type.startsWith('spec.')
      ? `\`${(tx as { specId?: string }).specId ?? ''}\``
      : tx.type === 'version.bump'
        ? `\`${(tx as { level?: string }).level ?? ''}\``
        : tx.type === 'versiontree.update'
          ? `\`${(tx as { dependency?: string }).dependency ?? ''}\``
          : ''
    lines.push(`- \`${tx.id}\` **${tx.type}** ${detail}`)
  }

  lines.push('', '## 议题材料', '')
  lines.push(issue.materials.length === 0
    ? '_无材料_'
    : issue.materials.map(m => `- \`.bqc/issues/${issue.id}/${m}\``).join('\n'))
  return lines.join('\n')
}

function contentFor(root: string | undefined, uri: vscode.Uri): string {
  if (!root) return '# 未打开工作区'
  const parts = uri.path.split('/').filter(Boolean)
  const kind = parts[0]
  const rest = parts.slice(1).map(part => decodeURIComponent(part.replace(/\.md$/, '')))
  try {
    if (kind === 'component') return renderComponent(root, rest[0] ?? '')
    if (kind === 'spec') return renderSpec(root, `${rest[0] ?? ''}|${rest[1] ?? ''}`)
    if (kind === 'issue') return renderIssue(root, rest[0] ?? '')
  } catch (error) {
    return `# 读取失败\n\n${error instanceof Error ? error.message : String(error)}`
  }
  return '# 未知对象'
}

/** 只读文件系统：让详情页以真实只读文档打开，而非可编辑的虚拟缓冲区。 */
class DetailFileSystem implements vscode.FileSystemProvider {
  private readonly changed = new vscode.EventEmitter<vscode.FileChangeEvent[]>()
  readonly onDidChangeFile = this.changed.event
  constructor(private readonly root: () => string | undefined) {}

  watch(): vscode.Disposable {
    return { dispose: () => undefined }
  }

  stat(uri: vscode.Uri): vscode.FileStat {
    const text = contentFor(this.root(), uri)
    return { type: vscode.FileType.File, ctime: 0, mtime: 0, size: Buffer.byteLength(text, 'utf8') }
  }

  readFile(uri: vscode.Uri): Uint8Array {
    return Buffer.from(contentFor(this.root(), uri), 'utf8')
  }

  readDirectory(): [string, vscode.FileType][] {
    throw vscode.FileSystemError.NoPermissions('BQC 详情只读')
  }

  createDirectory(): void {
    throw vscode.FileSystemError.NoPermissions('BQC 详情只读')
  }

  writeFile(): void {
    throw vscode.FileSystemError.NoPermissions('BQC 详情只读')
  }

  delete(): void {
    throw vscode.FileSystemError.NoPermissions('BQC 详情只读')
  }

  rename(): void {
    throw vscode.FileSystemError.NoPermissions('BQC 详情只读')
  }

  copy(): void {
    throw vscode.FileSystemError.NoPermissions('BQC 详情只读')
  }
}

export function registerDetailProvider(context: vscode.ExtensionContext, root: () => string | undefined): void {
  context.subscriptions.push(
    vscode.workspace.registerFileSystemProvider('bqc', new DetailFileSystem(root), {
      isCaseSensitive: true,
      isReadonly: true,
    }),
  )
}
