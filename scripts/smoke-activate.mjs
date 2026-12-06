/**
 * 在 Node 中用一个最小 vscode 桩运行 dist/extension.cjs 的 activate，
 * 用于确认构建产物能在宿主之外完成激活并启动 MCP。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const stubDir = join(tmpdir(), 'bqc-vscode-stub', 'node_modules', 'vscode')
mkdirSync(stubDir, { recursive: true })

writeFileSync(join(stubDir, 'package.json'), JSON.stringify({ name: 'vscode', main: 'index.js' }))
writeFileSync(join(stubDir, 'index.js'), `
class EventEmitter { constructor(){ this.l=[]; this.event=()=>{} } fire(){} dispose(){} }
class TreeItem { constructor(label, state){ this.label=label; this.collapsibleState=state } }
const noop = () => ({ dispose(){} })
const workspaceRoot = process.env.BQC_WS
module.exports = {
  EventEmitter, TreeItem,
  TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
  StatusBarAlignment: { Left: 1, Right: 2 },
  workspace: {
    workspaceFolders: [{ uri: { fsPath: workspaceRoot } }],
    getConfiguration: () => ({ get: (_k, d) => d }),
    registerTextDocumentContentProvider: noop,
    createFileSystemWatcher: () => ({ onDidCreate: noop, onDidChange: noop, onDidDelete: noop, dispose(){} }),
    openTextDocument: async () => ({}),
  },
  window: {
    registerTreeDataProvider: noop,
    createStatusBarItem: () => ({ show(){}, dispose(){}, text: '', tooltip: '', command: '' }),
    showInformationMessage: async () => undefined,
    showWarningMessage: async () => undefined,
    showErrorMessage: async (m) => { console.error('ERR', m); return undefined },
    showInputBox: async () => undefined,
    showQuickPick: async () => undefined,
    showTextDocument: async () => ({}),
  },
  commands: { registerCommand: noop },
  env: { openExternal: async () => true },
  Uri: {
    parse: (s) => ({ toString: () => s, path: s.replace('bqc:/', '/') }),
    joinPath: (base, p) => ({ fsPath: String(base) + '/' + p }),
  },
}
`)

const require = createRequire(import.meta.url)
const target = process.argv[2]
const extension = require(target)
const context = {
  subscriptions: [],
  extensionUri: { fsPath: process.cwd() },
}
await extension.activate(context)
console.log('activated')
