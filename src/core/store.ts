/** 存储层：.bqc 下的读写。所有写入都在这里收口。 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Component, Issue, Spec, Transaction } from './model.ts'

export function bqcRoot(workspaceDir: string): string {
  return join(workspaceDir, '.bqc')
}

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback
  return JSON.parse(readFileSync(file, 'utf8')) as T
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export function readText(file: string): string {
  if (!existsSync(file)) throw new Error(`文件不存在：${file}`)
  return readFileSync(file, 'utf8')
}

export function loadComponents(root: string): Component[] {
  const components = readJson<{ components: Component[] }>(join(root, 'components.json'), { components: [] }).components
  return components.map(component => {
    const legacy = component as Component & {
      status?: string
      releases?: { version: string; commit: string; releasedAt: string }[]
    }
    const states = component.versionStates ?? (legacy.releases ?? []).map(release => ({
      version: release.version,
      status: 'released' as const,
      commit: release.commit,
      releasedAt: release.releasedAt,
    }))
    if (legacy.status === 'released' && !states.some(state => state.version === component.currentVersion)) {
      states.push({ version: component.currentVersion, status: 'released' })
    }
    return { ...component, versionStates: states }
  })
}

export function saveComponents(root: string, components: Component[]): void {
  writeJson(join(root, 'components.json'), { components })
}

export function specsFile(root: string, component: string, version: string): string {
  return join(root, 'specs', component, `${version}.json`)
}

export function loadSpecs(root: string, component: string, version: string): Spec[] {
  return readJson<{ specs: Spec[] }>(specsFile(root, component, version), { specs: [] }).specs
}

export function saveSpecs(root: string, component: string, version: string, specs: Spec[]): void {
  writeJson(specsFile(root, component, version), { specs })
}

export function issueDir(root: string, id: string): string {
  return join(root, 'issues', id)
}

export function archiveDir(root: string, id: string): string {
  return join(root, 'archive', id)
}

export function listIssues(root: string): Issue[] {
  const dir = join(root, 'issues')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .map(e => readJson<Issue | null>(join(dir, e.name, 'issue.json'), null))
    .filter((i): i is Issue => i !== null)
}

export function loadIssue(root: string, id: string): Issue {
  const file = join(issueDir(root, id), 'issue.json')
  const issue = readJson<Issue | null>(file, null)
  if (!issue) throw new Error(`议题不存在：${id}`)
  return issue
}

export function saveIssue(root: string, issue: Issue): void {
  writeJson(join(issueDir(root, issue.id), 'issue.json'), issue)
}

export function nextIssueId(root: string): string {
  const dir = join(root, 'issues')
  const names = existsSync(dir) ? readdirSync(dir) : []
  let max = 0
  for (const name of names) {
    const match = /^ISSUE-(\d+)$/.exec(name)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `ISSUE-${String(max + 1).padStart(4, '0')}`
}

export function createIssueDir(root: string, id: string): void {
  mkdirSync(join(issueDir(root, id), 'materials'), { recursive: true })
  mkdirSync(join(issueDir(root, id), 'tx'), { recursive: true })
  mkdirSync(join(issueDir(root, id), 'payloads'), { recursive: true })
}

export function loadTransactions(root: string, issue: Issue): Transaction[] {
  const dir = join(issueDir(root, issue.id), 'tx')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .sort()
    .map(f => readJson<Transaction>(join(dir, f), {} as Transaction))
}

export function issueFileContent(root: string, issue: Issue, relativePath: string): string {
  return readText(join(issueDir(root, issue.id), relativePath))
}

export function archiveIssue(root: string, issue: Issue): void {
  mkdirSync(join(root, 'archive'), { recursive: true })
  const from = issueDir(root, issue.id)
  const to = archiveDir(root, issue.id)
  if (existsSync(to)) rmSync(to, { recursive: true, force: true })
  renameSync(from, to)
  writeJson(join(to, 'issue.json'), issue)
}
