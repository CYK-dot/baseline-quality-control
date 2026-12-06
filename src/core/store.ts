/** 存储层：.bqc 下的读写。所有写入都在这里收口。 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Component, Issue, Spec } from './model.ts'
import type { Tx } from './tx.ts'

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
  const specs = readJson<{ specs: Spec[] }>(specsFile(root, component, version), { specs: [] }).specs
  const paths = new Set(specs.map(spec => spec.path))

  // 旧数据里的 parent 可能是末段名而不是路径，按唯一末段补齐成路径。
  const resolveParent = (parent: string | null): string | null => {
    if (!parent || paths.has(parent)) return parent
    const candidates = specs.filter(spec => spec.path === parent || spec.path.endsWith(`/${parent}`))
    return candidates.length === 1 ? candidates[0]!.path : parent
  }

  return specs.map(spec => ({
    parent: resolveParent(spec.parent),
    path: spec.path,
    title: spec.title,
    body: spec.body,
  }))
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

function readIssuesFrom(dir: string): Issue[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => readJson<Issue | null>(join(dir, entry.name, 'issue.json'), null))
    .filter((issue): issue is Issue => issue !== null)
}

export function listIssues(root: string): Issue[] {
  return readIssuesFrom(join(root, 'issues')).filter(issue => issue.status !== 'rejected')
}

export function listArchivedIssues(root: string): Issue[] {
  return readIssuesFrom(join(root, 'archive'))
}

/** 先找活动议题，再找归档；归档只读但可追溯。 */
export function loadIssue(root: string, id: string): Issue {
  const active = readJson<Issue | null>(join(issueDir(root, id), 'issue.json'), null)
  if (active) return active
  const archived = readJson<Issue | null>(join(archiveDir(root, id), 'issue.json'), null)
  if (archived) return archived
  throw new Error(`议题不存在：${id}`)
}

export function saveIssue(root: string, issue: Issue): void {
  writeJson(join(issueDir(root, issue.id), 'issue.json'), issue)
}

export function nextIssueId(root: string): string {
  let max = 0
  for (const dir of [join(root, 'issues'), join(root, 'archive')]) {
    if (!existsSync(dir)) continue
    for (const name of readdirSync(dir)) {
      const match = /^ISSUE-(\d+)$/.exec(name)
      if (match) max = Math.max(max, Number(match[1]))
    }
  }
  return `ISSUE-${String(max + 1).padStart(4, '0')}`
}

export function createIssueDir(root: string, id: string): void {
  mkdirSync(join(issueDir(root, id), 'materials'), { recursive: true })
  mkdirSync(join(issueDir(root, id), 'tx'), { recursive: true })
  mkdirSync(join(issueDir(root, id), 'payloads'), { recursive: true })
}

export function loadTransactions(root: string, issue: Issue): Tx[] {
  const dir = join(issueDir(root, issue.id), 'tx')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .sort()
    .map(f => readJson<Tx>(join(dir, f), {} as Tx))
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
