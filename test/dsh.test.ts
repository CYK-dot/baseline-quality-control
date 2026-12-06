import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  buildBlock, dshStatus, hasBlock, installToDsh, listProfiles, removeBlock, resolveProfile, uninstallFromDsh, upsertBlock,
} from '../src/dsh/adapt.ts'

const URL = 'http://127.0.0.1:8721/mcp'

function fixture() {
  const home = mkdtempSync(join(tmpdir(), 'bqc-dsh-'))
  const profile = join(home, 'profiles', 'desktop')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'cordis.patch.yml'), '- id: ui-theme\n  config:\n    preference: dark\n', 'utf8')
  const source = join(home, 'skills-src')
  for (const name of ['bqc-basis', 'bqc-design', 'bqc-develop', 'bqc-test']) {
    mkdirSync(join(source, name), { recursive: true })
    writeFileSync(join(source, name, 'SKILL.md'), `---\nname: ${name}\ndescription: test\n---\n`, 'utf8')
  }
  return { home, profile, source }
}

test('托管块可追加、可替换、可移除', () => {
  const base = '- id: ui-theme\n'
  const once = upsertBlock(base, URL)
  assert.ok(hasBlock(once))
  assert.ok(once.includes('url: ' + URL))

  const twice = upsertBlock(once, 'http://127.0.0.1:9000/mcp')
  assert.equal((twice.match(/>\/\/\/ baseline-qc:start|>>> baseline-qc:managed >>>/g) ?? []).length, 1)
  assert.ok(twice.includes('9000'))
  assert.ok(!twice.includes(URL))

  const removed = removeBlock(twice)
  assert.ok(!hasBlock(removed))
  assert.ok(removed.includes('ui-theme'))
})

test('安装后写入配置、技能与标记，卸载可完全还原', () => {
  const { home, profile, source } = fixture()
  const original = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')

  const record = installToDsh({ home, profile, skillsSource: source, url: URL })
  assert.equal(record.skills.length, 4)
  assert.ok(dshStatus(home).installed)

  const patched = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
  assert.ok(patched.includes('bqc-mcp'))
  assert.ok(patched.includes(URL))
  assert.ok(readFileSync(join(home, 'skills', 'bqc-basis', 'SKILL.md'), 'utf8').includes('bqc-basis'))

  const result = uninstallFromDsh(home)
  assert.equal(result.removedSkills.length, 4)
  assert.ok(!dshStatus(home).installed)
  assert.equal(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8').trim(), original.trim())
})

test('重复安装不会产生重复块', () => {
  const { home, profile, source } = fixture()
  installToDsh({ home, profile, skillsSource: source, url: URL })
  installToDsh({ home, profile, skillsSource: source, url: 'http://127.0.0.1:9001/mcp' })
  const patched = readFileSync(join(profile, 'cordis.patch.yml'), 'utf8')
  assert.equal(patched.split('bqc-mcp').length - 1, 1)
  assert.ok(patched.includes('9001'))
})

test('profile 解析：指定优先，多个时要求指定', () => {
  const { home } = fixture()
  mkdirSync(join(home, 'profiles', 'web'), { recursive: true })
  writeFileSync(join(home, 'profiles', 'web', 'cordis.patch.yml'), '[]\n', 'utf8')

  assert.deepEqual(listProfiles(home).sort(), ['desktop', 'web'])
  assert.equal(resolveProfile(home, 'desktop'), join(home, 'profiles', 'desktop'))
  assert.throws(() => resolveProfile(home), /多个 DSH profile/)
})

test('没有安装记录时拒绝卸载', () => {
  const { home } = fixture()
  assert.throws(() => uninstallFromDsh(home), /安装记录/)
})

test('块内容包含 MCP 客户端配置', () => {
  const block = buildBlock(URL)
  assert.ok(block.includes("name: '@deepseek-ai/dsh-mcp-client'"))
  assert.ok(block.includes('serverName: bqc'))
  assert.ok(block.includes('transport: streamable-http'))
})
