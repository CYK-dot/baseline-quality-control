import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { bqcRoot, saveComponents } from '../src/core/store.ts'
import { saveCases } from '../src/core/cases.ts'
import { startMcp } from '../src/mcp/server.ts'

async function rpc(port: number, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  })
  return JSON.parse(await response.text()) as Record<string, unknown>
}

function textOf(result: Record<string, unknown>): string {
  const content = (result.result as { content: { text: string }[] }).content
  return content[0]!.text
}

function seed(): string {
  const workspace = mkdtempSync(join(tmpdir(), 'bqc-mcp-'))
  const root = bqcRoot(workspace)
  mkdirSync(join(root, 'specs', 'bqc'), { recursive: true })
  saveComponents(root, [{ id: 'bqc', name: 'BQC', currentVersion: '1.0.1', versions: ['1.0.1'], versionStates: [{ version: '1.0.1', status: 'development' }], dependencies: [] }])
  writeFileSync(join(root, 'specs', 'bqc', '1.0.1.json'), JSON.stringify({
    specs: [
      { parent: null, path: 'bqc', title: 'BQC', body: '' },
      { parent: 'bqc', path: 'bqc/api', title: '接口', body: '' },
    ],
  }), 'utf8')
  saveCases(root, [{ id: 'escape', title: '转义', ref: 'tests/x', specs: ['bqc/api'], status: 'implemented' }])
  return dirname(root)
}

test('MCP 协议：初始化、工具列表与节点查询', async () => {
  const project = seed()
  const server = await startMcp(0)
  try {
    const init = await rpc(server.port, {
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } },
    })
    assert.equal((init.result as { serverInfo: { name: string } }).serverInfo.name, 'bqc')

    const tools = await rpc(server.port, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} })
    const names = (tools.result as { tools: { name: string }[] }).tools.map(item => item.name)
    assert.ok(names.includes('issue_open'))
    assert.ok(names.includes('root_info'))
    assert.ok(names.includes('case_list'))
    assert.ok(!names.includes('component_get'))
    assert.ok(!names.includes('spec_get'))
    assert.ok(!names.includes('case_get'))
    assert.ok(!names.includes('workspace_init'))
    assert.ok(!names.includes('issue_approve'))
    assert.ok(!names.includes('issue_reject'))

    const node = await rpc(server.port, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'node_get', arguments: { root: project, address: 'case.escape' } } })
    const detail = JSON.parse(textOf(node)) as { type: string; fields: { specs: string[] } }
    assert.equal(detail.type, 'case')
    assert.deepEqual(detail.fields.specs, ['bqc/api'])
  } finally {
    await server.close()
  }
})

test('每次调用必须传入根组件路径', async () => {
  const project = seed()
  const server = await startMcp(0)
  try {
    const info = await rpc(server.port, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'root_info', arguments: { root: project } } })
    const payload = JSON.parse(textOf(info)) as { component: string; version: string }
    assert.equal(payload.component, 'bqc')
    assert.equal(payload.version, '1.0.1')

    const missing = await rpc(server.port, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'component_list', arguments: {} } })
    assert.match(textOf(missing), /必须传入根组件路径/)

    const cold = await rpc(server.port, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'component_list', arguments: { root: join(tmpdir(), 'bqc-not-init') } } })
    assert.match(textOf(cold), /未初始化/)
  } finally {
    await server.close()
  }
})

test('MCP 拒绝未知工具并返回错误', async () => {
  const project = seed()
  const server = await startMcp(0)
  try {
    const response = await rpc(server.port, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'nope', arguments: { root: project } } })
    assert.match(textOf(response), /未知工具/)
  } finally {
    await server.close()
  }
})
