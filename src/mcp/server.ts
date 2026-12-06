/** MCP 服务：无会话 JSON-RPC over HTTP，进程重启不影响已连接客户端。 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { Issue } from '../core/model.ts'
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
          return text(loadComponents(root()))
        case 'component_get': {
          const component = loadComponents(root()).find(c => c.id === args.component)
          if (!component) return errorText(`组件不存在：${String(args.component)}`)
          const version = typeof args.version === 'string' ? args.version : component.currentVersion
          return text({ ...component, version, specs: loadSpecs(root(), component.id, version) })
        }
        case 'spec_list':
          return text(loadSpecs(root(), String(args.component), String(args.version)))
        case 'spec_get': {
          const specs = loadSpecs(root(), String(args.component), String(args.version))
          const found = specs.find(s => s.id === args.spec || s.path === args.spec)
          return found ? text(found) : errorText(`规格不存在：${String(args.spec)}`)
        }
        case 'issue_list': {
          const issues = listIssues(root()).map(summary)
          return text(args.status ? issues.filter(i => i.status === args.status) : issues)
        }
        case 'issue_get':
          return text(loadIssue(root(), String(args.issueId)))
        case 'issue_open': {
          const issue = openIssue(root(), {
            title: String(args.title),
            component: String(args.component),
            ...(typeof args.baseVersion === 'string' ? { baseVersion: args.baseVersion } : {}),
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

  const handle = async (request: RpcRequest): Promise<Json | undefined> => {
    if (request.method === 'initialize') {
      const requested = typeof request.params?.protocolVersion === 'string' ? request.params.protocolVersion : PROTOCOL
      return ok(request.id, {
        protocolVersion: requested,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'bqc', version: '0.0.9' },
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
