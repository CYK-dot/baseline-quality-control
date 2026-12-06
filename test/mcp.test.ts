import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { startMcp } from '../src/mcp/server.ts'
import { bqcRoot, saveComponents, saveSpecs } from '../src/core/store.ts'

let nextId = 1

async function rpc(port: number, body: unknown, session?: string): Promise<{ json: any; session?: string }> {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(session ? { 'mcp-session-id': session } : {}),
    },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  const payload = response.headers.get('content-type')?.includes('text/event-stream')
    ? text.split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).pop()
    : JSON.parse(text)
  const id = response.headers.get('mcp-session-id') ?? undefined
  return { json: payload, ...(id ? { session: id } : {}) }
}

test('MCP 服务可初始化、列出工具并创建议题', async () => {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-mcp-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '0.0.8', versions: ['0.0.8'], versionStates: [], dependencies: [] }])
  saveSpecs(root, 'bqc', '0.0.8', [{ id: 'bqc', parent: null, path: 'bqc', title: 'BQC', body: 'old' }])

  const port = 18000 + nextId++
  const server = await startMcp(() => root, port)
  try {
    const init = await rpc(port, {
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    })
    assert.equal(init.json.result.serverInfo.name, 'bqc')
    const session = init.session

    const list = await rpc(port, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, session)
    const names = list.json.result.tools.map((t: { name: string }) => t.name)
    assert.ok(names.includes('issue_open'))
    assert.ok(names.includes('tx_catalog'))
    assert.ok(!names.includes('issue_approve'), '不得向 AI 暴露批准能力')

    const component = await rpc(port, {
      jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: { name: 'component_get', arguments: { component: 'bqc' } },
    }, session)
    const detail = JSON.parse(component.json.result.content[0].text)
    assert.equal(detail.address, 'component.bqc')
    assert.deepEqual(detail.versions.map((item: { address: string }) => item.address), ['component.bqc.version/0.0.8'])

    const open = await rpc(port, {
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'issue_open', arguments: { title: '改 a', component: 'bqc' } },
    }, session)
    assert.equal(open.json.result.isError, undefined)
    const created = JSON.parse(open.json.result.content[0].text)
    assert.match(created.id, /^ISSUE-\d{4}$/)

    writeFileSync(join(root, 'issues', created.id, 'tx', 'tx-001.json'), JSON.stringify({ id: 'tx-001', tree: 'component', path: 'bqc.version/0.0.9', action: 'add', value: 'patch' }))
    const close = await rpc(port, {
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: { name: 'issue_close_request', arguments: { issueId: created.id, summary: 'ok' } },
    }, session)
    assert.equal(JSON.parse(close.json.result.content[0].text).status, 'closing')
  } finally {
    await server.close()
  }
})
