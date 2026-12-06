/** 版本发行：把当前版本标记为已发行，并绑定对应的 git 提交。 */
import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'
import { loadComponents, saveComponents } from './store.ts'

export interface ReleaseResult {
  version: string
  commit: string
}

export function headCommit(root: string): string {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dirname(root), encoding: 'utf8' }).trim()
}

export function releaseComponent(root: string, componentId: string): ReleaseResult {
  const components = loadComponents(root)
  const component = components.find(c => c.id === componentId)
  if (!component) throw new Error(`组件不存在：${componentId}`)
  if (component.releases.some(release => release.version === component.currentVersion)) {
    throw new Error(`${component.currentVersion} 已经发行，不能再发行一次`)
  }

  const commit = headCommit(root)
  component.status = 'released'
  component.releases = [
    ...component.releases,
    { version: component.currentVersion, commit, releasedAt: new Date().toISOString() },
  ]
  saveComponents(root, components)
  return { version: component.currentVersion, commit }
}
