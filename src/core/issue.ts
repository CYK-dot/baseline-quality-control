/** 议题生命周期：创建、提交评审、关闭请求、批准、打回。 */
import { join } from 'node:path'
import { existsSync, rmSync } from 'node:fs'
import type { Component, Issue, Level } from './model.ts'
import type { Tx } from './tx.ts'
import { reviewTemplate, writeReviewMaterial, writeTransactionFiles } from './review.ts'
import { validateAndApply } from './tx.ts'
import { headCommit } from './git.ts'
import { loadCases, saveCases } from './cases.ts'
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
  input: { title: string; component: string; baseVersion?: string; transactions?: Tx[] },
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

  const txs = input.transactions ?? []
  if (txs.length > 0) {
    writeTransactionFiles(root, id, txs)
    writeReviewMaterial(root, id, reviewTemplate(issue, txs, root))
    issue.transactions = txs.map(tx => `tx/${tx.id}.json`)
    issue.materials = ['materials/review.md']
  }

  saveIssue(root, issue)
  return issue
}

export function submitIssue(root: string, id: string): Issue {
  const issue = loadIssue(root, id)
  if (issue.status !== 'editing' && issue.status !== 'pending') {
    throw new Error(`议题状态不允许提交：${issue.status}`)
  }

  const txs = loadTransactions(root, issue)
  if (txs.length > 0) {
    const materialPath = join(issueDir(root, issue.id), 'materials', 'review.md')
    if (!existsSync(materialPath)) throw new Error('缺少评审材料：materials/review.md')
    const material = readText(materialPath)
    const missing = txs.filter(tx => !material.includes(`${tx.node}.${tx.action}`))
    if (missing.length > 0) {
      throw new Error(`材料与事务不一致，缺少：${missing.map(tx => `${tx.node}.${tx.action}`).join('、')}`)
    }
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
  validateAndApply(txs, { component, specs: loadSpecs(root, component.id, component.currentVersion), cases: loadCases(root) }, component.currentVersion)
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

/** 撤回议题：终态，置为 rejected 并归档，不再出现在活动列表。 */
export function withdrawIssue(root: string, id: string, reason: string): Issue {
  const issue = loadIssue(root, id)
  if (issue.status === 'resolved' || issue.status === 'rejected') {
    throw new Error(`议题已结束，无法撤回：${issue.status}`)
  }
  issue.status = 'rejected'
  issue.rejection = { reason, at: new Date().toISOString() }
  delete issue.closeSummary
  archiveIssue(root, issue)
  return issue
}

export function approveClose(root: string, id: string): { issue: Issue; version: string } {
  const issue = loadIssue(root, id)
  if (issue.status !== 'closing') throw new Error(`议题不在关闭请求状态：${issue.status}`)

  const components = loadComponents(root)
  const component = requireComponent(components, issue.component)
  const txs = loadTransactions(root, issue) as unknown as Tx[]
  const specs = loadSpecs(root, component.id, component.currentVersion)
  const cases = loadCases(root)
  const result = validateAndApply(txs, { component, specs, cases }, component.currentVersion)
  const next = result.draft.component

  if (next.versionStates.some(state => state.status === 'released' && !state.commit)) {
    const commit = headCommit(root)
    const releasedAt = new Date().toISOString()
    next.versionStates = next.versionStates.map(state =>
      state.status === 'released' && !state.commit ? { ...state, commit, releasedAt } : state)
  }

  saveComponents(root, components.map(item => (item.id === next.id ? next : item)))
  saveSpecs(root, component.id, result.version, result.draft.specs)
  saveCases(root, result.draft.cases)

  issue.status = 'resolved'
  archiveIssue(root, issue)
  return { issue, version: result.version }
}

export function issueMaterials(root: string, issue: Issue): string[] {
  return issue.materials.map(rel => join(issueDir(root, issue.id), rel))
}

export { readText }
