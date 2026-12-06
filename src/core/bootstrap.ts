/** 工作区初始化：仅在没有 .bqc 时建立根组件与根规格。 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { assertName } from './address.ts'
import { parseVersion } from './model.ts'

export interface InitInput {
  component: string
  name: string
  version?: string
  specTitle?: string
  specBody?: string
}

export function initWorkspace(root: string, input: InitInput): { component: string; version: string } {
  if (existsSync(join(root, 'components.json'))) throw new Error('工作区已初始化，不能重复初始化')
  assertName(input.component, '组件')
  if (!input.name.trim()) throw new Error('组件名称不能为空')

  const version = input.version ?? '0.1.0'
  parseVersion(version)

  mkdirSync(join(root, 'specs', input.component), { recursive: true })
  writeFileSync(join(root, 'components.json'), `${JSON.stringify({
    components: [{
      id: input.component,
      name: input.name.trim(),
      currentVersion: version,
      versions: [version],
      versionStates: [{ version, status: 'development' }],
      dependencies: [],
    }],
  }, null, 2)}\n`, 'utf8')

  writeFileSync(join(root, 'specs', input.component, `${version}.json`), `${JSON.stringify({
    specs: [{
      parent: null,
      path: input.component,
      title: input.specTitle?.trim() || input.name.trim(),
      body: input.specBody ?? '承诺对外提供的能力。',
    }],
  }, null, 2)}\n`, 'utf8')

  writeFileSync(join(root, 'cases.json'), `${JSON.stringify({ cases: [] }, null, 2)}\n`, 'utf8')
  return { component: input.component, version }
}
