/** 扩展入口：注册三棵树、详情页、命令与 MCP 服务开关。 */
import * as vscode from 'vscode'
import { approveClose, rejectClose, withdrawIssue } from './core/issue.ts'
import { initWorkspace } from './core/bootstrap.ts'
import { bqcRoot, listIssues, loadComponents } from './core/store.ts'
import { activeVersionOf, setActiveVersion } from './core/state.ts'
import { dshStatus, installToDsh, listProfiles, resolveDshHome, uninstallFromDsh } from './dsh/adapt.ts'
import { startMcp, type McpHandle } from './mcp/server.ts'
import { CaseList, ComponentTree, IssueTree, SpecTree } from './ui/views.ts'
import { DetailPanels, type DetailState } from './ui/panel.ts'

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
}

function bqc(): string | undefined {
  const workspace = workspaceRoot()
  return workspace ? bqcRoot(workspace) : undefined
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const componentTree = new ComponentTree(bqc)
  const specTree = new SpecTree(bqc)
  const issueTree = new IssueTree(bqc)
  const caseList = new CaseList(bqc)
  const refresh = (): void => {
    componentTree.refresh()
    specTree.refresh()
    issueTree.refresh()
    caseList.refresh()
    updateStatus()
  }

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('bqc.components', componentTree),
    vscode.window.registerTreeDataProvider('bqc.specs', specTree),
    vscode.window.registerTreeDataProvider('bqc.issues', issueTree),
    vscode.window.registerTreeDataProvider('bqc.cases', caseList),
  )
  const panels = new DetailPanels(bqc, () => refresh())

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50)
  status.command = 'bqc.toggleMcp'
  context.subscriptions.push(status)

  let mcp: McpHandle | undefined
  let starting = false

  const updateStatus = (): void => {
    const closing = bqc() ? listIssues(bqc()!).filter(i => i.status === 'closing').length : 0
    status.text = mcp ? `BQC MCP :${mcp.port}` : 'BQC MCP 关闭'
    if (closing > 0) status.text += ` · 待关闭 ${closing}`
    status.tooltip = mcp ? 'MCP 服务运行中，点击关闭' : '点击开启 MCP 服务'
    status.show()
  }

  const stopMcp = async (): Promise<void> => {
    if (!mcp) return
    const handle = mcp
    mcp = undefined
    await handle.close().catch(() => undefined)
    updateStatus()
  }

  const startMcpServer = async (): Promise<void> => {
    if (mcp || starting) return
    starting = true
    try {
      const port = vscode.workspace.getConfiguration('bqc').get<number>('mcp.port', 8721)
      mcp = await startMcp(bqc, port)
      vscode.window.showInformationMessage(`BQC MCP 已启动：http://127.0.0.1:${port}/mcp`)
    } catch (error) {
      vscode.window.showErrorMessage(`BQC MCP 启动失败：${error instanceof Error ? error.message : String(error)}`)
    } finally {
      starting = false
      updateStatus()
    }
  }

  const requireStatus = (id: string, status: 'closing'): void => {
    const root = bqc()
    if (!root) throw new Error('未打开工作区')
    const issue = listIssues(root).find(i => i.id === id)
    if (!issue) throw new Error(`议题不存在：${id}`)
    if (issue.status !== status) throw new Error(`议题状态不是待关闭：${issue.status}`)
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('bqc.openDetail', (node) => {
      if (node) panels.open(stateOf(node))
    }),
    vscode.commands.registerCommand('bqc.initWorkspace', async () => {
      const root = bqc()
      if (!root) return
      try {
        const component = await vscode.window.showInputBox({ title: '初始化 BQC 工作区', prompt: '根组件 id（字母、数字、下划线、减号）', ignoreFocusOut: true })
        if (!component?.trim()) return
        const name = await vscode.window.showInputBox({ title: '组件显示名称', prompt: '例如 Baseline QC', ignoreFocusOut: true })
        if (!name?.trim()) return
        const confirm = await vscode.window.showWarningMessage(
          `将在当前工作区创建根组件 ${component.trim()} 与根规格，初始化只能由人执行。`,
          { modal: true },
          '初始化')
        if (!confirm) return
        const result = initWorkspace(root, { component: component.trim(), name: name.trim() })
        refresh()
        vscode.window.showInformationMessage(`BQC 已初始化：${result.component} @ ${result.version}`)
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
      }
    }),
    vscode.commands.registerCommand('bqc.refresh', refresh),
    vscode.commands.registerCommand('bqc.switchVersion', async (node?: { payload?: string }) => {
      const root = bqc()
      if (!root || !node?.payload) return
      try {
        const component = loadComponents(root).find(item => item.id === node.payload)
        if (!component) throw new Error(`组件不存在：${node.payload}`)
        const active = activeVersionOf(root, component)
        const picked = await vscode.window.showQuickPick(
          component.versions.slice().reverse().map(version => ({
            label: version,
            description: version === active ? '当前活跃' : version === component.currentVersion ? '最新' : undefined,
          })),
          { title: `切换 ${component.id} 的活跃版本` },
        )
        if (!picked) return
        setActiveVersion(root, component, picked.label)
        refresh()
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
      }
    }),
    vscode.commands.registerCommand('bqc.approveIssue', async (node?: { payload?: string }) => {
      const root = bqc()
      const id = node?.payload ?? (await pickClosing(root))
      if (!root || !id) return
      try {
        requireStatus(id, 'closing')
        const confirm = await vscode.window.showWarningMessage(
          `批准 ${id} 并执行议题中的事务？批准后规格与版本都会落地。`,
          { modal: true },
          '批准关闭',
        )
        if (confirm !== '批准关闭') return
        const { version } = approveClose(root, id)
        refresh()
        vscode.window.showInformationMessage(`${id} 已关闭，版本推进到 ${version}。`)
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
      }
    }),
    vscode.commands.registerCommand('bqc.rejectIssue', async (node?: { payload?: string }) => {
      const root = bqc()
      const id = node?.payload ?? (await pickClosing(root))
      if (!root || !id) return
      try {
        requireStatus(id, 'closing')
        const reason = await vscode.window.showInputBox({
          title: `打回 ${id}`,
          prompt: '说明需要修改什么，AI 会依此调整事务',
          ignoreFocusOut: true,
        })
        if (!reason?.trim()) return
        rejectClose(root, id, reason.trim())
        refresh()
        vscode.window.showInformationMessage(`${id} 已打回，状态回到评审中。`)
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
      }
    }),
    vscode.commands.registerCommand('bqc.withdrawIssue', async (node?: { payload?: string }) => {
      const root = bqc()
      if (!root || !node?.payload) return
      try {
        const id = node.payload
        const confirm = await vscode.window.showWarningMessage(
          `撤回 ${id}？撤回是终态，议题会立即归档，无法继续修改。`, { modal: true }, '撤回')
        if (!confirm) return
        const reason = await vscode.window.showInputBox({ title: `撤回 ${id}`, prompt: '撤回原因', ignoreFocusOut: true })
        if (!reason?.trim()) return
        withdrawIssue(root, id, reason.trim())
        refresh()
        vscode.window.showInformationMessage(`${id} 已撤回并归档。`)
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
      }
    }),
    vscode.commands.registerCommand('bqc.toggleMcp', async () => {
      if (mcp) await stopMcp()
      else await startMcpServer()
    }),
    vscode.commands.registerCommand('bqc.showSkills', async () => {
      const folder = vscode.Uri.joinPath(context.extensionUri, 'skills')
      await vscode.env.openExternal(folder)
    }),
    vscode.commands.registerCommand('bqc.installDsh', async () => {
      try {
        const home = resolveDshHome(vscode.workspace.getConfiguration('bqc').get<string>('dsh.home'))
        const configured = vscode.workspace.getConfiguration('bqc').get<string>('dsh.profile')
        const profile = await pickProfile(home, configured)
        if (!profile) return
        const url = mcpUrl()
        const confirm = await vscode.window.showWarningMessage(
          `将向 DSH 安装：\n\n配置：${profile}\\cordis.patch.yml\nMCP：${url}\n技能：${home}\\skills\n\n会先备份配置文件。`,
          { modal: true },
          '安装',
        )
        if (confirm !== '安装') return
        const record = installToDsh({
          home,
          profile,
          skillsSource: vscode.Uri.joinPath(context.extensionUri, 'skills').fsPath,
          url,
        })
        const reload = await vscode.window.showInformationMessage(
          `已安装到 DSH：${record.skills.length} 个技能，MCP 指向 ${url}。重启 DSH 后生效。`,
          '打开 DSH 目录',
        )
        if (reload === '打开 DSH 目录') await vscode.env.openExternal(vscode.Uri.file(home))
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
      }
    }),
    vscode.commands.registerCommand('bqc.uninstallDsh', async () => {
      try {
        const home = resolveDshHome(vscode.workspace.getConfiguration('bqc').get<string>('dsh.home'))
        const status = dshStatus(home)
        if (!status.installed) {
          vscode.window.showInformationMessage('BQC 未安装到 DSH。')
          return
        }
        const confirm = await vscode.window.showWarningMessage(
          `将从 DSH 移除 BQC：${status.skills.join('、')}，并删除配置中的 MCP 条目。`,
          { modal: true },
          '卸载',
        )
        if (confirm !== '卸载') return
        const result = uninstallFromDsh(home)
        vscode.window.showInformationMessage(
          `已卸载：${result.removedSkills.length} 个技能，配置已还原。重启 DSH 后生效。`,
        )
      } catch (error) {
        vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
      }
    }),
  )

  const watcher = vscode.workspace.createFileSystemWatcher('**/.bqc/**')
  watcher.onDidCreate(refresh)
  watcher.onDidChange(refresh)
  watcher.onDidDelete(refresh)
  context.subscriptions.push(watcher)

  updateStatus()
  void startMcpServer()
}

async function pickClosing(root: string | undefined): Promise<string | undefined> {
  if (!root) return undefined
  const closing = listIssues(root).filter(i => i.status === 'closing')
  if (closing.length === 0) {
    vscode.window.showInformationMessage('当前没有待关闭的议题。')
    return undefined
  }
  if (closing.length === 1) return closing[0]?.id
  return vscode.window.showQuickPick(
    closing.map(i => ({ label: i.id, description: i.title })),
    { title: '选择要处理的议题' },
  ).then(picked => picked?.label)
}

export async function deactivate(): Promise<void> {
  return
}

function stateOf(node: { kind: string; payload: string }): DetailState {
  if (node.kind === 'spec') return { kind: 'spec', key: node.payload }
  if (node.kind === 'case') return { kind: 'case', key: node.payload }
  if (node.kind === 'issue' || node.kind === 'tx') return { kind: 'issue', key: node.payload.split('|')[0]! }
  return { kind: 'component', key: node.payload }
}

async function pickComponent(root: string): Promise<string | undefined> {
  const components = loadComponents(root)
  if (components.length === 0) {
    vscode.window.showInformationMessage('没有可发行的组件。')
    return undefined
  }
  if (components.length === 1) return components[0]?.id
  const picked = await vscode.window.showQuickPick(
    components.map(component => ({ label: component.id, description: `${component.name} ${component.currentVersion}` })),
    { title: '选择要发行版本的组件' },
  )
  return picked?.label
}


function mcpUrl(): string {
  const port = vscode.workspace.getConfiguration('bqc').get<number>('mcp.port', 8721)
  return `http://127.0.0.1:${port}/mcp`
}

async function pickProfile(home: string, configured: string | undefined): Promise<string | undefined> {
  const name = configured?.trim()
  if (name) {
    const dir = vscode.Uri.joinPath(vscode.Uri.file(home), 'profiles', name).fsPath
    return dir
  }
  const candidates = listProfiles(home)
  if (candidates.length === 0) throw new Error('未找到 DSH profile，请确认 DSH 已初始化。')
  if (candidates.length === 1) {
    return vscode.Uri.joinPath(vscode.Uri.file(home), 'profiles', candidates[0]!).fsPath
  }
  const picked = await vscode.window.showQuickPick(
    candidates.map(candidate => ({ label: candidate })),
    { title: '选择要安装到的 DSH profile' },
  )
  if (!picked) return undefined
  return vscode.Uri.joinPath(vscode.Uri.file(home), 'profiles', picked.label).fsPath
}
