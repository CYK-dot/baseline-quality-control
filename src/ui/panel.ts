/** 详情面板：webview 渲染，支持跳转、版本切换与审批操作。 */
import * as vscode from 'vscode'
import { join } from 'node:path'
import type { Issue, Spec } from '../core/model.ts'
import { approveClose, rejectClose } from '../core/issue.ts'
import { releaseComponent } from '../core/release.ts'
import { listIssues, loadComponents, loadIssue, loadSpecs, loadTransactions } from '../core/store.ts'

export type DetailState =
  | { kind: 'component'; key: string; version?: string }
  | { kind: 'spec'; key: string; version?: string }
  | { kind: 'issue'; key: string }

const LABELS: Record<Issue['status'], string> = {
  editing: '编辑中',
  pending: '评审中',
  closing: '待关闭',
  resolved: '已关闭',
  rejected: '已拒绝',
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

function page(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<style>
 body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:20px 28px 40px}
 h1{font-size:20px;font-weight:600;margin:0 0 4px}
 .sub{color:var(--vscode-descriptionForeground);font-size:12px;margin-bottom:18px}
 h2{font-size:13px;font-weight:600;margin:22px 0 8px;color:var(--vscode-descriptionForeground);text-transform:none}
 .meta{display:grid;grid-template-columns:96px 1fr;gap:6px 12px;font-size:13px;margin:0 0 8px}
 .meta dt{color:var(--vscode-descriptionForeground)}
 .meta dd{margin:0}
 a{color:var(--vscode-textLink-foreground);cursor:pointer;text-decoration:none}
 a:hover{text-decoration:underline}
 ul{list-style:none;padding:0;margin:0}
 li{padding:5px 0;border-bottom:1px solid var(--vscode-panel-border)}
 li:last-child{border-bottom:none}
 button{font-family:inherit;font-size:12px;border:none;border-radius:2px;padding:5px 12px;cursor:pointer;
   background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
 button:hover{background:var(--vscode-button-hoverBackground)}
 button.secondary{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
 button.danger{background:var(--vscode-inputValidation-errorBackground);color:var(--vscode-foreground)}
 .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
 select{font-family:inherit;font-size:12px;padding:3px 6px;background:var(--vscode-dropdown-background);
   color:var(--vscode-dropdown-foreground);border:1px solid var(--vscode-dropdown-border)}
 .badge{font-size:11px;padding:1px 7px;border-radius:9px;background:var(--vscode-badge-background);color:var(--vscode-badge-foreground)}
 .body{white-space:pre-wrap;line-height:1.65;font-size:13px}
 .muted{color:var(--vscode-descriptionForeground)}
</style></head><body><h1>${esc(title)}</h1>${body}
<script>
const vscode = acquireVsCodeApi()
document.addEventListener('click', event => {
  const el = event.target.closest('[data-action]')
  if (!el) return
  const action = el.dataset.action
  if (action === 'approve' || action === 'reject') { vscode.postMessage({ type: action, id: el.dataset.id }); return }
  if (action === 'file') { vscode.postMessage({ type: 'file', path: el.dataset.path }); return }
  vscode.postMessage({ type: 'open', state: { kind: action, key: el.dataset.key } })
})
document.addEventListener('change', event => {
  const el = event.target.closest('[data-version-picker]')
  if (!el) return
  vscode.postMessage({ type: 'version', key: el.dataset.owner, version: el.value })
})
</script></body></html>`
}

export class DetailPanels {
  private readonly panels = new Map<string, vscode.WebviewPanel>()
  private readonly states = new Map<string, DetailState>()

  constructor(private readonly root: () => string | undefined, private readonly onChanged: () => void) {}

  dispose(): void {
    for (const panel of this.panels.values()) panel.dispose()
    this.panels.clear()
  }

  open(state: DetailState): void {
    const id = `${state.kind}:${state.key}`
    const existing = this.panels.get(id)
    if (existing) {
      existing.reveal()
      this.render(id, state)
      return
    }
    const panel = vscode.window.createWebviewPanel('bqcDetail', this.title(state), vscode.ViewColumn.Active, {
      enableScripts: true,
      retainContextWhenHidden: true,
    })
    this.panels.set(id, panel)
    this.states.set(id, state)
    panel.onDidDispose(() => {
      this.panels.delete(id)
      this.states.delete(id)
    })
    panel.webview.onDidReceiveMessage(async message => {
      await this.onMessage(id, message)
    })
    this.render(id, state)
  }

  private title(state: DetailState): string {
    if (state.kind === 'component') return `组件 ${state.key}`
    if (state.kind === 'issue') return `议题 ${state.key}`
    return `规格 ${state.key.split('|')[1] ?? state.key}`
  }

  private render(id: string, state: DetailState): void {
    const panel = this.panels.get(id)
    const root = this.root()
    if (!panel) return
    this.states.set(id, state)
    panel.title = this.title(state)
    panel.webview.html = root ? this.html(root, state) : page('未打开工作区', '<p class="body">请先打开包含 .bqc 的文件夹。</p>')
  }

  private async onMessage(id: string, message: Record<string, unknown>): Promise<void> {
    const root = this.root()
    if (!root) return
    try {
      if (message.type === 'open' && message.state) {
        this.open(message.state as DetailState)
        return
      }
      if (message.type === 'version') {
        const state = this.states.get(id)
        if (!state) return
        this.render(id, { ...state, version: String(message.version) } as DetailState)
        return
      }
      if (message.type === 'file') {
        const file = vscode.Uri.file(join(root, String(message.path ?? '')))
        const doc = await vscode.workspace.openTextDocument(file)
        await vscode.window.showTextDocument(doc, { preview: true })
        return
      }
      if (message.type === 'release') {
        const componentId = String(message.id ?? '')
        const confirm = await vscode.window.showWarningMessage(
          `把 ${componentId} 的当前版本标记为已发行？将记录当前 git 提交。`,
          { modal: true },
          '标记发行',
        )
        if (!confirm) return
        const result = releaseComponent(root, componentId)
        vscode.window.showInformationMessage(`${result.version} 已发行，对应提交 ${result.commit.slice(0, 7)}。`)
        this.onChanged()
        const state = this.states.get(id)
        if (state) this.render(id, state)
        return
      }
      if (message.type === 'approve' || message.type === 'reject') {
        const issueId = String(message.id ?? '')
        const confirm = await vscode.window.showWarningMessage(
          message.type === 'approve'
            ? `批准 ${issueId} 并执行事务？`
            : `打回 ${issueId}？请说明需要修改什么。`,
          { modal: true },
          message.type === 'approve' ? '批准关闭' : '打回',
        )
        if (!confirm) return
        if (message.type === 'approve') {
          const { version } = approveClose(root, issueId)
          vscode.window.showInformationMessage(`${issueId} 已关闭，版本推进到 ${version}。`)
        } else {
          const reason = await vscode.window.showInputBox({ prompt: '打回原因', ignoreFocusOut: true })
          if (!reason?.trim()) return
          rejectClose(root, issueId, reason.trim())
          vscode.window.showInformationMessage(`${issueId} 已打回。`)
        }
        this.onChanged()
        const state = this.states.get(id)
        if (state) this.render(id, state)
      }
    } catch (error) {
      vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
    }
  }

  private html(root: string, state: DetailState): string {
    if (state.kind === 'component') return this.componentHtml(root, state.key, state.version)
    if (state.kind === 'spec') return this.specHtml(root, state.key, state.version)
    return this.issueHtml(root, state.key)
  }

  private versionPicker(root: string, componentId: string, current: string, selected: string): string {
    const component = loadComponents(root).find(c => c.id === componentId)
    const versions = component?.versions.slice().reverse() ?? [selected]
    const options = versions.map(v => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(v)}${v === current ? '（当前）' : ''}</option>`).join('')
    return `<div class="row"><span class="muted">版本</span><select data-version-picker data-owner="${esc(componentId)}">${options}</select></div>`
  }

  private componentHtml(root: string, componentId: string, requested?: string): string {
    const components = loadComponents(root)
    const component = components.find(c => c.id === componentId)
    if (!component) return page('组件不存在', '<p class="body">未找到该组件。</p>')
    const version = requested ?? component.currentVersion
    const specs = loadSpecs(root, component.id, version)
    const issues = listIssues(root).filter(issue => issue.component === component.id)
    const released = component.releases.find(release => release.version === version)

    const releaseButton = component.status === 'development' && version === component.currentVersion
      ? `<div class="row"><button data-action="release" data-id="${esc(component.id)}">标记为已发行</button></div>`
      : ''

    const releaseList = component.releases.length === 0
      ? '<li class="muted">尚未发行</li>'
      : component.releases.slice().reverse().map(release => `<li>${esc(release.version)}
          <span class="muted">　${esc(release.commit.slice(0, 7))} · ${esc(release.releasedAt.slice(0, 10))}</span></li>`).join('')

    const specList = specs.filter(s => s.parent === null).length === 0
      ? '<li class="muted">该版本暂无规格</li>'
      : specs.filter(s => s.parent === null).map(s => this.specRow(specs, s, componentId)).join('')

    const issueList = issues.length === 0
      ? '<li class="muted">暂无相关议题</li>'
      : issues.map(i => `<li><a data-action="issue" data-key="${esc(i.id)}">${esc(i.title)}</a>
          <span class="badge">${LABELS[i.status]}</span></li>`).join('')

    const deps = component.dependencies.length === 0
      ? '<li class="muted">无引用</li>'
      : component.dependencies.map(d => `<li>${esc(d.component)} @ ${esc(d.version)}</li>`).join('')

    return page(component.name, `
<div class="sub">${esc(component.id)} · ${esc(version)} · ${released ? '已发行' : '开发中'}</div>
${this.versionPicker(root, component.id, component.currentVersion, version)}
${releaseButton}
<dl class="meta">
  <dt>全部版本</dt><dd>${esc(component.versions.join('、') || '无')}</dd>
  <dt>规格数量</dt><dd>${specs.length}</dd>
</dl>
<h2>发行记录</h2><ul>${releaseList}</ul>
<h2>组件引用</h2><ul>${deps}</ul>
<h2>规格树</h2><ul>${specList}</ul>
<h2>相关议题</h2><ul>${issueList}</ul>`)
  }

  private specRow(specs: readonly Spec[], spec: Spec, componentId: string): string {
    const children = specs.filter(s => s.parent === spec.id)
    const nested = children.length === 0 ? '' : `<ul>${children.map(c => this.specRow(specs, c, componentId)).join('')}</ul>`
    return `<li><a data-action="spec" data-key="${esc(`${componentId}|${spec.id}`)}">${esc(spec.title)}</a>
      <span class="muted">　${esc(spec.path)}</span>${nested}</li>`
  }

  private specHtml(root: string, key: string, requested?: string): string {
    const [componentId, specId] = key.split('|')
    const component = loadComponents(root).find(c => c.id === componentId)
    if (!component) return page('组件不存在', '<p class="body">未找到所属组件。</p>')
    const version = requested ?? component.currentVersion
    const specs = loadSpecs(root, component.id, version)
    const spec = specs.find(s => s.id === specId)
    if (!spec) return page('规格不存在', '<p class="body">该版本中未找到此规格。</p>')

    const parent = specs.find(s => s.id === spec.parent)
    const children = specs.filter(s => s.parent === spec.id)
    const related = this.issuesForSpec(root, component.id, spec.id)

    const parentHtml = parent
      ? `<a data-action="spec" data-key="${esc(`${component.id}|${parent.id}`)}">${esc(parent.path)}</a>`
      : '<span class="muted">无</span>'
    const childrenHtml = children.length === 0
      ? '<span class="muted">无</span>'
      : children.map(c => `<a data-action="spec" data-key="${esc(`${component.id}|${c.id}`)}">${esc(c.path)}</a>`).join('、')
    const relatedHtml = related.length === 0
      ? '<li class="muted">暂无相关议题</li>'
      : related.map(i => `<li><a data-action="issue" data-key="${esc(i.id)}">${esc(i.title)}</a>
          <span class="badge">${LABELS[i.status]}</span></li>`).join('')

    return page(spec.title, `
<div class="sub">${esc(spec.path)}</div>
${this.versionPicker(root, component.id, component.currentVersion, version)}
<dl class="meta">
  <dt>规格 ID</dt><dd>${esc(spec.id)}</dd>
  <dt>所属组件</dt><dd>${esc(component.name)}</dd>
  <dt>父规格</dt><dd>${parentHtml}</dd>
  <dt>子规格</dt><dd>${childrenHtml}</dd>
</dl>
<h2>承诺</h2><p class="body">${esc(spec.body)}</p>
<h2>相关议题</h2><ul>${relatedHtml}</ul>`)
  }

  private issuesForSpec(root: string, componentId: string, specId: string): Issue[] {
    return listIssues(root).filter(issue => {
      if (issue.component !== componentId) return false
      try {
        return loadTransactions(root, issue).some(tx => (tx as { specId?: string }).specId === specId)
      } catch {
        return false
      }
    })
  }

  private issueHtml(root: string, issueId: string): string {
    const issue = loadIssue(root, issueId)
    const transactions = loadTransactions(root, issue)
    const txList = transactions.length === 0
      ? '<li class="muted">无事务</li>'
      : transactions.map(tx => {
        const detail = tx.type.startsWith('spec.')
          ? ` <span class="muted">${esc((tx as { specId?: string }).specId ?? '')}</span>`
          : tx.type === 'version.bump'
            ? ` <span class="muted">${esc((tx as { level?: string }).level ?? '')}</span>`
            : ''
        return `<li><code>${esc(tx.id)}</code> ${esc(tx.type)}${detail}</li>`
      }).join('')

    const materials = issue.materials.length === 0
      ? '<li class="muted">无材料</li>'
      : issue.materials.map(m => `<li><a data-action="file" data-path="issues/${esc(issue.id)}/${esc(m)}">${esc(m)}</a></li>`).join('')

    const actions = issue.status === 'closing'
      ? `<div class="row">
           <button data-action="approve" data-id="${esc(issue.id)}">批准关闭</button>
           <button class="secondary" data-action="reject" data-id="${esc(issue.id)}">打回</button>
         </div>`
      : ''

    const notes = [
      issue.closeSummary ? `<dt>关闭说明</dt><dd>${esc(issue.closeSummary)}</dd>` : '',
      issue.rejection ? `<dt>上次打回</dt><dd>${esc(issue.rejection.reason)}</dd>` : '',
    ].join('')

    return page(issue.title, `
<div class="sub">${esc(issue.id)} · <span class="badge">${LABELS[issue.status]}</span></div>
<dl class="meta">
  <dt>组件</dt><dd>${esc(issue.component)} @ ${esc(issue.baseVersion)}</dd>
  <dt>事务数</dt><dd>${transactions.length}</dd>
  ${notes}
</dl>
${actions}
<h2>事务</h2><ul>${txList}</ul>
<h2>议题材料</h2><ul>${materials}</ul>`)
  }
}
