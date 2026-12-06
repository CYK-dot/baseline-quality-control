/** MCP 服务：把 BQC 的数据与议题操作暴露给 harness。 */
import { createServer, type Server } from 'node:http'
import { randomUUID } from 'node:crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import type { Issue } from '../core/model.ts'
import { openIssue, requestClose, submitIssue } from '../core/issue.ts'
import { listIssues, loadComponents, loadIssue, loadSpecs } from '../core/store.ts'

export interface McpHandle {
  port: number
  close: () => Promise<void>
}

function text(value: unknown): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function fail(error: unknown): { content: { type: 'text'; text: string }[]; isError: true } {
  const message = error instanceof Error ? error.message : String(error)
  return { content: [{ type: 'text', text: message }], isError: true }
}

function summary(issue: Issue): Omit<Issue, 'transactions'> & { transactionCount: number } {
  const { transactions, ...rest } = issue
  return { ...rest, transactionCount: transactions.length }
}

export async function startMcp(getRoot: () => string | undefined, port: number): Promise<McpHandle> {
  const root = (): string => {
    const value = getRoot()
    if (!value) throw new Error('未打开 BQC 工作区')
    return value
  }

  const server = new McpServer({ name: 'bqc', version: '0.0.1' })

  server.registerTool('component_list', { description: '列出全部组件及其版本' }, async () =>
    text(loadComponents(root())))

  server.registerTool('component_get', {
    description: '读取组件详情',
    inputSchema: { component: z.string(), version: z.string().optional() },
  }, async ({ component, version }) => {
    const found = loadComponents(root()).find(c => c.id === component)
    if (!found) return fail(new Error(`组件不存在：${component}`))
    const at = version ?? found.currentVersion
    return text({ ...found, version: at, specs: loadSpecs(root(), component, at) })
  })

  server.registerTool('spec_list', {
    description: '列出某组件某版本的规格',
    inputSchema: { component: z.string(), version: z.string() },
  }, async ({ component, version }) => text(loadSpecs(root(), component, version)))

  server.registerTool('spec_get', {
    description: '读取单个规格',
    inputSchema: { component: z.string(), version: z.string(), spec: z.string() },
  }, async ({ component, version, spec }) => {
    const found = loadSpecs(root(), component, version).find(s => s.id === spec || s.path === spec)
    return found ? text(found) : fail(new Error(`规格不存在：${spec}`))
  })

  server.registerTool('issue_list', {
    description: '列出现存议题',
    inputSchema: { status: z.string().optional() },
  }, async ({ status }) => {
    const issues = listIssues(root()).map(summary)
    return text(status ? issues.filter(i => i.status === status) : issues)
  })

  server.registerTool('issue_get', {
    description: '读取议题',
    inputSchema: { issueId: z.string() },
  }, async ({ issueId }) => text(loadIssue(root(), issueId)))

  server.registerTool('issue_open', {
    description: '创建议题，返回议题 id 与目录',
    inputSchema: {
      title: z.string(),
      component: z.string(),
      baseVersion: z.string().optional(),
    },
  }, async input => {
    try {
      const issue = openIssue(root(), input)
      return text({ ...issue, dir: `.bqc/issues/${issue.id}` })
    } catch (error) {
      return fail(error)
    }
  })

  server.registerTool('issue_submit', {
    description: '提交评审，状态转为 pending',
    inputSchema: { issueId: z.string() },
  }, async ({ issueId }) => {
    try {
      return text(submitIssue(root(), issueId))
    } catch (error) {
      return fail(error)
    }
  })

  server.registerTool('issue_close_request', {
    description: '提交关闭请求，状态转为 closing',
    inputSchema: { issueId: z.string(), summary: z.string() },
  }, async ({ issueId, summary }) => {
    try {
      return text(requestClose(root(), issueId, summary))
    } catch (error) {
      return fail(error)
    }
  })

  // 批准与打回只由 vscode 命令调用，不暴露给 AI。
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: () => randomUUID() })
  await server.connect(transport)

  const http: Server = createServer((req, res) => {
    if (!req.url?.startsWith('/mcp')) {
      res.writeHead(404).end()
      return
    }
    void transport.handleRequest(req, res).catch(error => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' })
      res.end(String(error))
    })
  })

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(port, '127.0.0.1', () => resolve())
  })

  return {
    port,
    close: async () => {
      await new Promise<void>(resolve => { http.close(() => resolve()) })
      await server.close()
    },
  }
}
