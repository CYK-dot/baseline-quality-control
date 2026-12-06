/** 工作区级 UI 状态：各组件当前活跃版本。与规格数据分开存放。 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Component } from './model.ts'

export interface WorkspaceState {
  activeVersions: Record<string, string>
}

export function stateFile(root: string): string {
  return join(root, 'state.json')
}

export function loadState(root: string): WorkspaceState {
  if (!existsSync(stateFile(root))) return { activeVersions: {} }
  try {
    const parsed = JSON.parse(readFileSync(stateFile(root), 'utf8')) as WorkspaceState
    return { activeVersions: parsed.activeVersions ?? {} }
  } catch {
    return { activeVersions: {} }
  }
}

export function saveState(root: string, state: WorkspaceState): void {
  mkdirSync(root, { recursive: true })
  writeFileSync(stateFile(root), `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}

/** 活跃版本；未设置或已失效时退回组件当前版本。 */
export function activeVersionOf(root: string, component: Component): string {
  const chosen = loadState(root).activeVersions[component.id]
  return chosen && component.versions.includes(chosen) ? chosen : component.currentVersion
}

export function setActiveVersion(root: string, component: Component, version: string): void {
  if (!component.versions.includes(version)) throw new Error(`版本不存在：${version}`)
  const state = loadState(root)
  saveState(root, { ...state, activeVersions: { ...state.activeVersions, [component.id]: version } })
}
