/** MCP 服务：无会话 JSON-RPC over HTTP，进程重启不影响已连接客户端。 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { Component, Issue } from '../core/model.ts'
import type { Tx } from '../core/tx.ts'
import { stateOf } from '../core/model.ts'
import { effectiveStatus, loadCases, reportCase } from '../core/cases.ts'
import { parseAddress } from '../core/address.ts'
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
  const root = (): string => {
    const value = getRoot()
    if (!value) throw new Error('未打开 BQC 工作区')
    return value
  }
  const catalog = createIssueCatalog()

  const call = async (name: string, args: Json): Promise<Json> => {
    try {
      switch (name) {
        case 'component_list':
          return text(loadComponents(root()).map(withAddresses))
        case 'component_get': {
          const component = loadComponents(root()).find(c => c.id === args.component)
          if (!component) return errorText(`组件不存在：${String(args.component)}`)
          const version = typeof args.version === 'string' ? args.version : component.currentVersion
          return text({ ...withAddresses(component), version, specs: loadSpecs(root(), component.id, version) })
        }
        case 'node_get':
          return nodeGet(args)
        case 'tx_catalog':
          return text({
            name: 'tree.路径.字段.动作',
            trees: {
              spec: {
                pathExample: 'bqc/ui/release',
                actions: {
                  add: 'value 为标题，payload 为正文',
                  delete: '只能删除叶节点',
                  modify: { fields: { body: 'payload 为新正文', title: 'value 为新标题', parent: 'value 为新父路径或 null' } },
                },
              },
              component: {
                pathExample: 'bqc、bqc.version/0.0.9、bqc.dependency/lib-x',
                actions: {
                  version: { add: 'value 为 major|minor|patch，版本号由路径给出', delete: '不能删当前版本与已发行版本', modify: { fields: { status: 'value 为 released|eos' } } },
                  dependency: { modify: { fields: { version: 'value 为目标版本' } } },
                },
              },
              case: {
                pathExample: 'case.bqc/escape',
                actions: {
                  add: 'spec、title、ref 必填，绑定到规格地址',
                  delete: 'value 为删除理由',
                  modify: { fields: { spec: 'value 为新规格地址', title: 'value 为新标题', ref: 'value 为新测试位置' } },
                },
                note: '用例状态不在事务里改，用 case_report 刷新',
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

  const nodeGet = (args: Json): Json => {
    const parsed = parseAddress(String(args.address ?? ''))
    const components = loadComponents(root())
    const component = components.find(item => item.id === parsed.componentId)
    if (!component) return errorText(`组件不存在：${parsed.componentId}`)
    const version = typeof args.version === 'string' ? args.version : component.currentVersion
    const depth = Math.max(0, Math.min(2, Number(args.depth ?? 1)))
    const base = `component.${component.id}`

    if (parsed.kind === 'component') {
      return text({
        tree: 'component', kind: 'component', address: base, version, title: component.name,
        fields: { currentVersion: component.currentVersion, versionCount: component.versions.length },
        children: depth === 0 ? [] : component.versions.map(item => ({
          kind: 'version', address: `${base}.version/${item}`, title: item, status: stateOf(component, item),
        })),
        links: { dependencies: `${base}.dependency/…` },
      })
    }

    if (parsed.kind === 'version') {
      if (!component.versions.includes(parsed.id!)) return errorText(`版本不存在：${parsed.id}`)
      const record = component.versionStates.find(state => state.version === parsed.id)
      return text({
        tree: 'component', kind: 'version', address: `${base}.version/${parsed.id}`, version: parsed.id, title: parsed.id,
        fields: { status: stateOf(component, parsed.id!), commit: record?.commit ?? null, releasedAt: record?.releasedAt ?? null },
        links: { component: base },
      })
    }

    if (parsed.kind === 'dependency') {
      const dependency = component.dependencies.find(item => item.component === parsed.id)
      if (!dependency) return errorText(`组件引用不存在：${parsed.id}`)
      return text({
        tree: 'component', kind: 'dependency', address: `${base}.dependency/${parsed.id}`, version, title: parsed.id,
        fields: { version: dependency.version },
        links: { component: base },
      })
    }

    const specs = loadSpecs(root(), component.id, version)
    const spec = specs.find(item => item.path === parsed.path)
    if (!spec) return errorText(`规格不存在：${parsed.path}`)
    return text({
      tree: 'spec', kind: 'spec', address: `spec.${spec.path}`, version, title: spec.title,
      fields: { parent: spec.parent, body: spec.body },
      children: depth === 0 ? [] : specs.filter(item => item.parent === spec.path).map(item => ({
        kind: 'spec', address: `spec.${item.path}`, title: item.title,
      })),
      links: { parent: spec.parent ? `spec.${spec.parent}` : null },
    })
  }

  const handle = async (request: RpcRequest): Promise<Json | undefined> => {
    if (request.method === 'initialize') {
      const requested = typeof request.params?.protocolVersion === 'string' ? request.params.protocolVersion : PROTOCOL
      return ok(request.id, {
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'bqc', version: '1.0.0' },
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

  return {
    port,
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
