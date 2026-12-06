/** 议题生命周期：创建、提交评审、关闭请求、批准、打回。 */
import { join } from 'node:path'
import { rmSync } from 'node:fs'
import type { Component, Issue, Level } from './model.ts'
import { applySpecOps, bumpVersion, validateTransactions } from './model.ts'
import { headCommit } from './git.ts'
import {
  archiveIssue, createIssueDir, issueDir, issueFileContent, loadComponents, loadIssue, loadSpecs, loadTransactions,
  nextIssueId, readText, saveComponents, saveIssue, saveSpecs,
} from './store.ts'

function requireComponent(components: Component[], id: string): Component {
  const found = components.find(c => c.id === id)
  if (!found) throw new Error(`组件不存在：${id}`)
  return found
}

export function openIssue(
  root: string,
  input: { title: string; component: string; baseVersion?: string },
): Issue {
  const components = loadComponents(root)
  const component = requireComponent(components, input.component)
  const id = nextIssueId(root)
  const issue: Issue = {
    id,
    title: input.title,
    component: component.id,
    baseVersion: input.baseVersion ?? component.currentVersion,
    status: 'editing',
    materials: [],
    transactions: [],
  }
  createIssueDir(root, id)
  saveIssue(root, issue)
  return issue
}

export function submitIssue(root: string, id: string): Issue {
  const issue = loadIssue(root, id)
  if (issue.status !== 'editing' && issue.status !== 'pending') {
    throw new Error(`议题状态不允许提交：${issue.status}`)
  }
  issue.status = 'pending'
  saveIssue(root, issue)
  return issue
}

export function requestClose(root: string, id: string, summary: string): Issue {
  const issue = loadIssue(root, id)
  if (issue.status !== 'pending' && issue.status !== 'editing') {
    throw new Error(`议题状态不允许提交关闭请求：${issue.status}`)
  }
  const txs = loadTransactions(root, issue)
  const component = requireComponent(loadComponents(root), issue.component)
  validateTransactions(txs, component)
  issue.status = 'closing'
  issue.closeSummary = summary
  delete issue.rejection
  saveIssue(root, issue)
  return issue
}

export function rejectClose(root: string, id: string, reason: string): Issue {
  const issue = loadIssue(root, id)
  if (issue.status !== 'closing') throw new Error(`议题不在关闭请求状态：${issue.status}`)
  issue.status = 'editing'
  issue.rejection = { reason, at: new Date().toISOString() }
  delete issue.closeSummary
  saveIssue(root, issue)
  return issue
}

export function approveClose(root: string, id: string): { issue: Issue; version: string } {
  const issue = loadIssue(root, id)
  if (issue.status !== 'closing') throw new Error(`议题不在关闭请求状态：${issue.status}`)

  const components = loadComponents(root)
  const component = requireComponent(components, issue.component)
  const txs = loadTransactions(root, issue)
  validateTransactions(txs, component)

  const specs = loadSpecs(root, component.id, component.currentVersion)
  const nextSpecs = applySpecOps(specs, txs, rel => issueFileContent(root, issue, rel))

  const bump = txs.find(tx => tx.type === 'version.add') as { level: Level }
  const version = bumpVersion(component.currentVersion, bump.level)

  for (const tx of txs) {
    if (tx.type !== 'dependency.update') continue
    const dep = component.dependencies.find(d => d.component === tx.dependency)
    if (dep) dep.version = tx.version
  }
  component.currentVersion = version
  component.versions = [...new Set([...component.versions, version])].sort()

  const removed: string[] = []
  for (const tx of txs) {
    if (tx.type !== 'version.delete') continue
    component.versions = component.versions.filter(item => item !== tx.version)
    component.versionStates = component.versionStates.filter(state => state.version !== tx.version)
    removed.push(tx.version)
  }

  const commit = txs.some(tx => tx.type === 'version.update' && tx.status === 'released')
    ? headCommit(root)
    : undefined
  for (const tx of txs) {
    if (tx.type !== 'version.update') continue
    const states = component.versionStates.filter(state => state.version !== tx.version)
    states.push(tx.status === 'released'
      ? { version: tx.version, status: 'released', commit, releasedAt: new Date().toISOString() }
      : { version: tx.version, status: 'eos' })
    component.versionStates = states
  }

  saveComponents(root, components)
  saveSpecs(root, component.id, version, nextSpecs)
  for (const dropped of removed) {
    rmSync(join(root, 'specs', component.id, `${dropped}.json`), { force: true })
  }

  issue.status = 'resolved'
  archiveIssue(root, issue)
  return { issue, version }
}

export function issueMaterials(root: string, issue: Issue): string[] {
  return issue.materials.map(rel => join(issueDir(root, issue.id), rel))
}

export { readText }
