/** 与工作区 git 仓库的交互。 */
import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'

export function headCommit(root: string): string {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dirname(root), encoding: 'utf8' }).trim()
}
