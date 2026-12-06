/** MCP 服务：无会话 JSON-RPC over HTTP，进程重启不影响已连接客户端。 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import type { Component, Issue } from '../core/model.ts'
import type { Tx } from '../core/tx.ts'
import { stateOf } from '../core/model.ts'
import { effectiveStatus, loadCases, reportCase } from '../core/cases.ts'
import { parseNode } from '../core/nodes.ts'
import { openIssue, requestClose, submitIssue } from '../core/issue.ts'
import { listIssues, loadComponents, loadIssue, loadSpecs } from '../core/store.ts'
import { createIssueCatalog } from './catalog.ts'

export interface McpHandle {
  port: number
  close: () => Promise<void>
}

type Json = Record<string, unknown>

interface RpcRequest {
  jsonrpc: '2.0'
  id?: number | string | null
  method: string
  params?: Json
}

const PROTOCOL = '2025-06-18'

function ok(id: Json['id'], result: unknown): Json {
  return { jsonrpc: '2.0', id: id ?? null, result }
}

function fail(id: Json['id'], message: string, code = -32000): Json {
  return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }
}

function text(value: unknown, isError = false): Json {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], ...(isError ? { isError: true } : {}) }
}

function errorText(error: unknown): Json {
  return { content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true }
}

export async function startMcp(getRoot: () => string | undefined, port: number): Promise<McpHandle> {
  const defaultRoot = (): string => {
    const value = getRoot()
    if (!value) throw new Error('未打开 BQC 工作区')
    return value
  }
  const catalog = createIssueCatalog() as unknown as { name: string; description: string; inputSchema: { properties?: Record<string, unknown> } }[]
  catalog.push({ name: 'workspace_info', description: '返回当前绑定的工作区与组件版本', inputSchema: { properties: {} } })
  for (const tool of catalog) {
    tool.inputSchema.properties = tool.inputSchema.properties ?? {}
    tool.inputSchema.properties.workspace = { type: 'string', description: '工作区绝对路径，必须与 VS Code 打开的目录一致' }
  }

  const resolveRoot = (workspace: unknown): string => {
    const bound = defaultRoot()
    if (typeof workspace !== 'string' || !workspace.trim()) return bound
    const normalize = (value: string): string => resolve(value).replace(/[\\\\/]+$/, '').toLowerCase()
    if (normalize(workspace) !== normalize(bound)) {
      throw new Error(`该 BQC 服务只服务工作区 ${bound}；${workspace} 未在 VS Code 中打开`)
    }
    return bound
  }

  const call = async (name: string, args: Json): Promise<Json> => {
    try {
      const root = (): string => resolveRoot(args.workspace)
      switch (name) {
        case 'workspace_info': {
          const base = root()
          const component = loadComponents(base)[0]
          return text({ workspace: base, component: component?.id ?? null, version: component?.currentVersion ?? null })
        }
        case 'component_list':
          return text(loadComponents(root()).map(withAddresses))
        case 'component_get': {
          const component = loadComponents(root()).find(c => c.id === args.component)
          if (!component) return errorText(`组件不存在：${String(args.component)}`)
          const version = typeof args.version === 'string' ? args.version : component.currentVersion
          return text({ ...withAddresses(component), version, specs: loadSpecs(root(), component.id, version) })
        }
        case 'node_get':
          return nodeGet(args, root)
        case 'tx_catalog':
          return text({
            model: '节点.动作，动作只有 modify 与 delete；modify 可一次改 1~多个字段，多值字段整体替换',
            nodes: {
              spec: {
                example: 'spec.bqc/ui/release',
                fields: { title: '单值', body: '单值', children: '多值，子规格地址数组' },
                note: '新增规格 = 父节点 children 追加路径 + 新节点 modify 至少 title',
              },
              component: {
                example: 'component.bqc',
                fields: {
                  name: '单值',
                  versions: '多值，整体替换 [{ version, status, commit? }]',
                  'sub-components': '多值，整体替换 ["lib-x@1.2.0"]',
                },
              },
              case: {
                example: 'case.escape',
                fields: { title: '单值', ref: '单值', specs: '多值，规格地址数组', status: '只读，只能 case_report' },
                note: '可绑定多个规格，跨组件会被拒绝',
              },
            },
          })
        case 'spec_list':
          return text(loadSpecs(root(), String(args.component), String(args.version)))
        case 'case_list': {
          const spec = typeof args.spec === 'string' ? args.spec.replace(/^spec\./, '') : undefined
          const root0 = root()
          return text(loadCases(root0)
            .filter(item => !spec || item.specs.includes(spec))
            .map(item => ({ ...item, address: `case.${item.id}`, ...effectiveStatus(root0, item) })))
        }
        case 'case_get': {
          const wanted = String(args.caseId ?? '').replace(/^case\./, '')
          const item = loadCases(root()).find(entry => entry.id === wanted)
          if (!item) return errorText(`用例不存在：${String(args.caseId)}`)
          return text({ ...item, address: `case.${item.id}`, ...effectiveStatus(root(), item) })
        }
        case 'case_report': {
          const wanted = String(args.caseId ?? '').replace(/^case\./, '')
          const item = reportCase(root(), wanted, String(args.status ?? ''), typeof args.commit === 'string' ? args.commit : undefined)
          return text({ ...item, address: `case.${item.id}`, ...effectiveStatus(root(), item) })
        }
        case 'spec_list':
          return text(loadSpecs(root(), String(args.component), String(args.version)))
        case 'spec_get': {
          const specs = loadSpecs(root(), String(args.component), String(args.version))
          const wanted = String(args.spec ?? '').replace(/^spec\./, '')
          const found = specs.find(s => s.path === wanted)
          return found ? text(found) : errorText(`规格不存在：${String(args.spec)}`)
        }
        case 'issue_list': {
          const issues = listIssues(root()).map(summary)
          return text(args.status ? issues.filter(i => i.status === args.status) : issues)
        }
        case 'issue_get':
          return text(loadIssue(root(), String(args.issueId)))
        case 'issue_open': {
          const declared = Array.isArray(args.transactions) ? (args.transactions as unknown as Tx[]) : []
          const issue = openIssue(root(), {
            title: String(args.title),
            component: String(args.component),
            ...(typeof args.baseVersion === 'string' ? { baseVersion: args.baseVersion } : {}),
            transactions: declared,
          })
          return text({ ...issue, dir: `.bqc/issues/${issue.id}` })
        }
        case 'issue_submit':
          return text(submitIssue(root(), String(args.issueId)))
        case 'issue_close_request':
          return text(requestClose(root(), String(args.issueId), String(args.summary)))
        default:
          return errorText(`未知工具：${name}`)
      }
    } catch (error) {
      return errorText(error)
    }
  }

  const nodeGet = (args: Json, root: () => string): Json => {
    const raw = String(args.address ?? '')
    const ref = parseNode(raw)
    const depth = Math.max(0, Math.min(2, Number(args.depth ?? 1)))

    if (ref.type === 'case') {
      const item = loadCases(root()).find(entry => entry.id === ref.path)
      if (!item) return errorText(`用例不存在：${ref.path}`)
      const effective = effectiveStatus(root(), item)
      return text({
        type: 'case', address: `case.${item.id}`, title: item.title,
        fields: { title: item.title, ref: item.ref, specs: item.specs, status: effective.status },
        links: { specs: item.specs.map(path => `spec.${path}`) },
        stale: effective.stale,
      })
    }

    const componentId = ref.path.split('/')[0]!
    const component = loadComponents(root()).find(item => item.id === componentId)
    if (!component) return errorText(`组件不存在：${componentId}`)
    const version = typeof args.version === 'string' ? args.version : component.currentVersion

    if (ref.type === 'component') {
      return text({
        type: 'component', address: `component.${component.id}`, title: component.name,
        fields: {
          name: component.name,
          versions: component.versions.map(item => ({ version: item, status: stateOf(component, item) })),
          'sub-components': component.dependencies.map(dep => `${dep.component}@${dep.version}`),
        },
      })
    }

    const specs = loadSpecs(root(), componentId, version)
    const spec = specs.find(item => item.path === ref.path)
    if (!spec) return errorText(`规格不存在：${ref.path}`)
    const children = specs.filter(item => item.parent === spec.path).map(item => item.path)
    const bound = loadCases(root()).filter(item => item.specs.includes(spec.path)).map(item => `case.${item.id}`)

    return text({
      type: 'spec', address: `spec.${spec.path}`, version, title: spec.title,
      fields: { title: spec.title, body: spec.body, children },
      children: depth === 0 ? [] : children.map(path => ({ type: 'spec', address: `spec.${path}` })),
      links: { parent: spec.parent ? `spec.${spec.parent}` : null, cases: bound },
    })
  }

  const handle = async (request: RpcRequest): Promise<Json | undefined> => {
    if (request.method === 'initialize') {
      const requested = typeof request.params?.protocolVersion === 'string' ? request.params.protocolVersion : PROTOCOL
      return ok(request.id, {
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'bqc', version: '1.3.0' },
      })
    }
    if (request.method === 'ping') return ok(request.id, {})
    if (request.method === 'tools/list') return ok(request.id, { tools: catalog })
    if (request.method === 'tools/call') {
      const params = request.params ?? {}
      const name = String(params.name ?? '')
      const args = (params.arguments ?? {}) as Json
      return ok(request.id, await call(name, args))
    }
    if (request.id === undefined || request.id === null) return undefined
    return fail(request.id, `不支持的方法：${request.method}`, -32601)
  }

  const http: Server = createServer((req, res) => {
    void onRequest(req, res, handle)
  })

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(port, '127.0.0.1', () => resolve())
  })

  const bound = http.address();
  const actualPort = bound && typeof bound === 'object' ? bound.port : port
  return {
    port: actualPort,
    close: async () => {
      await new Promise<void>(resolve => { http.close(() => resolve()) })
    },
  }
}

function summary(issue: Issue): Omit<Issue, 'transactions'> & { transactionCount: number } {
  const { transactions, ...rest } = issue
  return { ...rest, transactionCount: transactions.length }
}

/** 把组件树成员展开成可寻址的形态，供 AI 直接使用，不再靠约定猜测。 */
function withAddresses(component: Component): Record<string, unknown> {
  return {
    id: component.id,
    name: component.name,
    address: `component.${component.id}`,
    currentVersion: component.currentVersion,
    versions: component.versions.map(version => ({
      version,
      address: `component.${component.id}.version/${version}`,
      status: stateOf(component, version),
      ...(component.versionStates.find(state => state.version === version)?.commit
        ? { commit: component.versionStates.find(state => state.version === version)!.commit }
        : {}),
    })),
    dependencies: component.dependencies.map(dependency => ({
      component: dependency.component,
      address: `component.${component.id}.dependency/${dependency.component}`,
      version: dependency.version,
    })),
  }
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function onRequest(
  req: IncomingMessage,
  res: ServerResponse,
  handle: (request: RpcRequest) => Promise<Json | undefined>,
): Promise<void> {
  if (!req.url?.startsWith('/mcp')) {
    res.writeHead(404).end()
    return
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { allow: 'POST' }).end()
    return
  }
  try {
    const body = JSON.parse(await readBody(req)) as RpcRequest | RpcRequest[]
    const requests = Array.isArray(body) ? body : [body]
    const responses: Json[] = []
    for (const request of requests) {
      const response = await handle(request)
      if (response) responses.push(response)
    }
    if (responses.length === 0) {
      res.writeHead(202).end()
      return
    }
    const payload = Array.isArray(body) ? responses : responses[0]
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload))
  } catch (error) {
    res.writeHead(400, { 'content-type': 'application/json' })
      .end(JSON.stringify(fail(null, error instanceof Error ? error.message : String(error), -32700)))
  }
}
