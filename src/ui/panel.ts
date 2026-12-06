/** 详情面板：组件、规格、用例、议题，统一两栏展示事务。 */
import * as vscode from 'vscode'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Issue, Spec } from '../core/model.ts'
import { stateOf } from '../core/model.ts'
import { activeVersionOf } from '../core/state.ts'
import { qualified } from '../core/address.ts'
import { effectiveStatus, isGodCase, loadCases } from '../core/cases.ts'
import { applyTxs, type Tx } from '../core/tx.ts'
import { approveClose, rejectClose } from '../core/issue.ts'
import { listArchivedIssues, listIssues, loadComponents, loadIssue, loadSpecs, loadTransactions, readText, issueDir } from '../core/store.ts'

export type DetailState =
  | { kind: 'component'; key: string; version?: string }
  | { kind: 'spec'; key: string; version?: string }
  | { kind: 'case'; key: string }
  | { kind: 'issue'; key: string }

const VERSION_LABELS = { development: '开发中', released: '已发行', eos: 'EOS' } as const
const CASE_LABELS = { none: '未实现', implemented: '已实现', passing: '通过', failing: '失败' } as const
const LABELS: Record<Issue['status'], string> = {
  editing: '修改中', pending: '评审中', closing: '待关闭', resolved: '已关闭', rejected: '已拒绝',
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}

function formatValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '（无）'
  if (Array.isArray(value)) return value.length === 0 ? '（空）' : JSON.stringify(value)
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function page(title: string, body: string): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">
<style>
 body{font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0;padding:20px 28px 40px}
 h1{font-size:20px;font-weight:600;margin:0 0 4px}
 .sub{color:var(--vscode-descriptionForeground);font-size:12px;margin-bottom:18px}
 h2{font-size:13px;font-weight:600;margin:22px 0 8px;color:var(--vscode-descriptionForeground)}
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
 button.secondary{background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground)}
 .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
 select{font-family:inherit;font-size:12px;padding:3px 6px;background:var(--vscode-dropdown-background);
   color:var(--vscode-dropdown-foreground);border:1px solid var(--vscode-dropdown-border)}
 .badge{font-size:11px;padding:1px 7px;border-radius:9px;background:var(--vscode-badge-background);color:var(--vscode-badge-foreground)}
 .body{white-space:pre-wrap;line-height:1.65;font-size:13px}
 .muted{color:var(--vscode-descriptionForeground)}
 .compare{display:grid;grid-template-columns:1fr 1fr;gap:10px}
 .col-title{font-size:11px;color:var(--vscode-descriptionForeground);margin-bottom:4px}
 pre.payload{font-family:var(--vscode-editor-font-family);font-size:12px;line-height:1.5;
   background:var(--vscode-textCodeBlock-background);border-radius:3px;padding:8px 10px;margin:0;
   white-space:pre-wrap;max-height:320px;overflow:auto}
 li.tx{border-bottom:1px solid var(--vscode-panel-border);padding:10px 0}
 .tx-head{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;margin-bottom:6px}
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

  open(state: DetailState): void {
    const id = `${state.kind}:${state.key}`
    const existing = this.panels.get(id)
    if (existing) {
      existing.reveal()
      this.render(id, state)
      return
    }
    const panel = vscode.window.createWebviewPanel('bqcDetail', this.title(state), vscode.ViewColumn.Active, {
      enableScripts: true, retainContextWhenHidden: true,
    })
    this.panels.set(id, panel)
    this.states.set(id, state)
    panel.onDidDispose(() => { this.panels.delete(id); this.states.delete(id) })
    panel.webview.onDidReceiveMessage(async message => { await this.onMessage(id, message as Record<string, unknown>) })
    this.render(id, state)
  }

  private title(state: DetailState): string {
    if (state.kind === 'component') return `组件 ${state.key}`
    if (state.kind === 'issue') return `议题 ${state.key}`
    if (state.kind === 'case') return `用例 ${state.key}`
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
      if (message.type === 'open' && message.state) { this.open(message.state as DetailState); return }
      if (message.type === 'version') {
        const state = this.states.get(id)
        if (state) this.render(id, { ...state, version: String(message.version) } as DetailState)
        return
      }
      if (message.type === 'file') {
        const raw = String(message.path ?? '')
        const active = join(root, raw)
        const archived = join(root, raw.replace(/^issues[\\/]/, 'archive/'))
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(existsSync(active) ? active : archived))
        await vscode.window.showTextDocument(doc, { preview: true })
        return
      }
      if (message.type === 'approve' || message.type === 'reject') {
        const issueId = String(message.id ?? '')
        const confirm = await vscode.window.showWarningMessage(
          message.type === 'approve' ? `批准 ${issueId} 并执行事务？` : `打回 ${issueId}？`, { modal: true },
          message.type === 'approve' ? '批准关闭' : '打回')
        if (!confirm) return
        if (message.type === 'approve') {
          const { version } = approveClose(root, issueId)
          vscode.window.showInformationMessage(`${issueId} 已关闭，版本 ${version}。`)
        } else {
          const reason = await vscode.window.showInputBox({ prompt: '打回原因', ignoreFocusOut: true })
          if (!reason?.trim()) return
          rejectClose(root, issueId, reason.trim())
        }
        this.onChanged()
        const state = this.states.get(id)
        if (state) this.render(id, state)
      }
    } catch (error) {
      vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
    }
  }

  private draftOf(root: string, componentId: string) {
    const components = loadComponents(root)
    const component = components.find(item => item.id === componentId)
    if (!component) throw new Error(`组件不存在：${componentId}`)
    const version = activeVersionOf(root, component)
    return {
      component,
      version,
      draft: { component, specs: loadSpecs(root, component.id, version), cases: loadCases(root) },
    }
  }

  private versionPicker(root: string, componentId: string, selected: string): string {
    const component = loadComponents(root).find(c => c.id === componentId)
    const versions = component?.versions.slice().reverse() ?? [selected]
    const options = versions.map(v => `<option value="${esc(v)}"${v === selected ? ' selected' : ''}>${esc(v)}</option>`).join('')
    return `<div class="row"><span class="muted">版本</span><select data-version-picker data-owner="${esc(componentId)}">${options}</select></div>`
  }

  private componentHtml(root: string, componentId: string, requested?: string): string {
    const { component, version, draft } = this.draftOf(root, componentId)
    const at = requested ?? version
    const specs = loadSpecs(root, component.id, at)
    const issues = [...listIssues(root), ...listArchivedIssues(root)].filter(issue => issue.component === component.id)

    const versions = component.versions.slice().reverse().map(v => {
      const record = component.versionStates.find(item => item.version === v)
      return `<li>${esc(v)} <span class="badge">${VERSION_LABELS[stateOf(component, v)]}</span>
        <span class="muted">　${esc(record?.commit?.slice(0, 7) ?? '')}</span></li>`
    }).join('')

    const subs = component.dependencies.length === 0
      ? '<li class="muted">无子组件</li>'
      : component.dependencies.map(dep => `<li>${esc(dep.component)} @ ${esc(dep.version)}</li>`).join('')

    const specList = specs.filter(s => s.parent === null).map(s => this.specRow(specs, s, component.id)).join('') || '<li class="muted">该版本无规格</li>'
    const issueList = issues.map(i => `<li><a data-action="issue" data-key="${esc(i.id)}">${esc(i.title)}</a> <span class="badge">${LABELS[i.status]}</span></li>`).join('') || '<li class="muted">暂无议题</li>'

    return page(component.name, `
<div class="sub">${esc(at)} · ${VERSION_LABELS[stateOf(component, at)]}</div>
${this.versionPicker(root, component.id, at)}
<dl class="meta"><dt>地址</dt><dd><code>${esc(qualified('component', component.id))}</code></dd>
  <dt>规格数量</dt><dd>${draft.specs.length}</dd></dl>
<h2>版本</h2><ul>${versions}</ul>
<h2>子组件</h2><ul>${subs}</ul>
<h2>规格树</h2><ul>${specList}</ul>
<h2>议题</h2><ul>${issueList}</ul>`)
  }

  private specRow(specs: readonly Spec[], spec: Spec, componentId: string): string {
    const children = specs.filter(s => s.parent === spec.path)
    const nested = children.length === 0 ? '' : `<ul>${children.map(c => this.specRow(specs, c, componentId)).join('')}</ul>`
    return `<li><a data-action="spec" data-key="${esc(`${componentId}|${spec.path}`)}">${esc(spec.title)}</a>
      <span class="muted">　${esc(spec.path)}</span>${nested}</li>`
  }

  private specHtml(root: string, key: string, requested?: string): string {
    const [componentId, specPath] = key.split('|')
    const { component, version, draft } = this.draftOf(root, componentId ?? '')
    const at = requested ?? version
    const specs = draft.specs
    const spec = specs.find(s => s.path === specPath)
    if (!spec) return page('规格不存在', '<p class="body">该版本中没有这条规格。</p>')

    const parent = specs.find(s => s.path === spec.parent)
    const children = specs.filter(s => s.parent === spec.path)
    const bound = draft.cases.filter(item => item.specs.includes(spec.path))
    const related = this.issuesForSpec(root, spec.path)

    const parentHtml = parent ? `<a data-action="spec" data-key="${esc(`${componentId}|${parent.path}`)}">${esc(parent.path)}</a>` : '<span class="muted">无</span>'
    const childrenHtml = children.length === 0 ? '<span class="muted">无</span>'
      : children.map(c => `<a data-action="spec" data-key="${esc(`${componentId}|${c.path}`)}">${esc(c.path)}</a>`).join('、')
    const caseHtml = bound.length === 0 ? '<li class="muted">暂无绑定用例</li>'
      : bound.map(item => {
        const effective = effectiveStatus(root, item)
        const badge = effective.stale ? '已过期' : CASE_LABELS[effective.status]
        return `<li><a data-action="case" data-key="${esc(item.id)}">${esc(item.title)}</a> <span class="badge">${badge}</span>${isGodCase(item) ? ' <span class="badge">多规格</span>' : ''}</li>`
      }).join('')
    const relatedHtml = related.map(i => `<li><a data-action="issue" data-key="${esc(i.id)}">${esc(i.title)}</a> <span class="badge">${LABELS[i.status]}</span></li>`).join('') || '<li class="muted">暂无相关议题</li>'

    return page(spec.title, `
<div class="sub">${esc(at)}</div>
${this.versionPicker(root, component.id, at)}
<dl class="meta"><dt>地址</dt><dd><code>${esc(qualified('spec', spec.path))}</code></dd>
  <dt>父规格</dt><dd>${parentHtml}</dd><dt>子规格</dt><dd>${childrenHtml}</dd></dl>
<h2>承诺</h2><p class="body">${esc(spec.body)}</p>
<h2>绑定用例</h2><ul>${caseHtml}</ul>
<h2>相关议题</h2><ul>${relatedHtml}</ul>`)
  }

  private caseHtml(root: string, id: string): string {
    const item = loadCases(root).find(entry => entry.id === id)
    if (!item) return page('用例不存在', '<p class="body">未找到该用例。</p>')
    const effective = effectiveStatus(root, item)
    const status = effective.stale ? '已过期（需重新验证）' : CASE_LABELS[effective.status]
    const specs = item.specs.map(path => `<li><a data-action="spec" data-key="${esc(`${path.split('/')[0]}|${path}`)}">${esc(qualified('spec', path))}</a></li>`).join('')
    return page(item.title, `
<div class="sub">${esc(status)}${isGodCase(item) ? ' · 多规格绑定' : ''}</div>
<dl class="meta"><dt>地址</dt><dd><code>${esc(qualified('case', item.id))}</code></dd>
  <dt>测试位置</dt><dd><code>${esc(item.ref)}</code></dd>
  <dt>验证提交</dt><dd>${item.commit ? `<code>${esc(item.commit.slice(0, 7))}</code>` : '<span class="muted">未验证</span>'}</dd></dl>
<h2>绑定规格</h2><ul>${specs}</ul>`)
  }

  private issuesForSpec(root: string, specPath: string): Issue[] {
    return [...listIssues(root), ...listArchivedIssues(root)].filter(issue => {
      try {
        return loadTransactions(root, issue).some(tx => tx.node === `spec.${specPath}`)
      } catch {
        return false
      }
    })
  }

  private issueHtml(root: string, issueId: string): string {
    const issue = loadIssue(root, issueId)
    const txs = loadTransactions(root, issue)
    const component = loadComponents(root).find(item => item.id === issue.component)
    const specs = component ? loadSpecs(root, component.id, component.currentVersion) : []
    let snapshots: { tx: Tx; before: Record<string, unknown>; after: Record<string, unknown> }[] = []
    try {
      snapshots = applyTxs(txs, { component: component!, specs, cases: loadCases(root) }).snapshots
    } catch {
      snapshots = txs.map(tx => ({ tx, before: {}, after: tx.fields ?? {} }))
    }

    const txList = snapshots.length === 0 ? '<li class="muted">无事务</li>'
      : snapshots.map(snapshot => `<li class="tx"><div class="tx-head"><code>${esc(snapshot.tx.node)}.${esc(snapshot.tx.action)}</code></div>
          ${this.fieldsTable(snapshot.before, snapshot.after)}</li>`).join('')

    const materials = issue.materials.map(m => `<li><a data-action="file" data-path="issues/${esc(issue.id)}/${esc(m)}">${esc(m)}</a></li>`).join('') || '<li class="muted">无材料</li>'
    const actions = issue.status === 'closing'
      ? `<div class="row"><button data-action="approve" data-id="${esc(issue.id)}">批准关闭</button><button class="secondary" data-action="reject" data-id="${esc(issue.id)}">打回</button></div>` : ''
    const notes = [
      issue.closeSummary ? `<dt>关闭说明</dt><dd>${esc(issue.closeSummary)}</dd>` : '',
      issue.rejection ? `<dt>上次打回</dt><dd>${esc(issue.rejection.reason)}</dd>` : '',
    ].join('')

    return page(issue.title, `
<div class="sub">${esc(issue.id)} · <span class="badge">${LABELS[issue.status]}</span></div>
<dl class="meta"><dt>组件</dt><dd>${esc(issue.component)}</dd><dt>基线</dt><dd>${esc(issue.baseVersion)}</dd><dt>事务数</dt><dd>${txs.length}</dd>${notes}</dl>
${actions}
<h2>事务</h2><ul>${txList}</ul>
<h2>议题材料</h2><ul>${materials}</ul>`)
  }

  private fieldsTable(before: Record<string, unknown>, after: Record<string, unknown>): string {
    const fields = [...new Set([...Object.keys(before), ...Object.keys(after)])]
    if (fields.length === 0) return ''
    return fields.map(field => `<div class="compare" style="margin-top:6px">
      <div><div class="col-title">${esc(field)} 改动前</div><pre class="payload">${esc(formatValue(before[field]))}</pre></div>
      <div><div class="col-title">${esc(field)} 改动后</div><pre class="payload">${esc(formatValue(after[field]))}</pre></div>
    </div>`).join('')
  }

  private html(root: string, state: DetailState): string {
    if (state.kind === 'component') return this.componentHtml(root, state.key, state.version)
    if (state.kind === 'spec') return this.specHtml(root, state.key, state.version)
    if (state.kind === 'case') return this.caseHtml(root, state.key)
    return this.issueHtml(root, state.key)
  }
}
