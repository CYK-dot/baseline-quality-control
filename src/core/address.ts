/** 地址解析：斜杠与点号两种写法映射到同一身份。 */

export type NodeKind = 'component' | 'version' | 'dependency' | 'spec'

export interface Address {
  tree: 'spec' | 'component'
  componentId: string
  kind: NodeKind
  id?: string
  path?: string
}

/** 组件与规格名称只允许字母、数字、下划线与减号。 */
export const NAME_PATTERN = /^[A-Za-z0-9_-]+$/

export function validName(name: string): boolean {
  return NAME_PATTERN.test(name)
}

export function assertName(name: string, what: string): void {
  if (!validName(name)) throw new Error(`${what}名称只能用字母、数字、下划线与减号：${name}`)
}

/**
 * 接受两种写法：
 *   bqc/ui/release 或 bqc.ui.release        → 规格
 *   bqc.version/0.0.9 或 bqc.version.0.0.9  → 组件成员
 */
export function parseAddress(input: string): Address {
  let text = input.trim()
  let hint: 'spec' | 'component' | undefined
  if (text.startsWith('component.')) {
    hint = 'component'
    text = text.slice('component.'.length)
  } else if (text.startsWith('spec.')) {
    hint = 'spec'
    text = text.slice('spec.'.length)
  }

  const member = /^([^./]+)\.(version|dependency)[./](.+)$/.exec(text)
  if (member) {
    if (hint === 'spec') throw new Error(`规格树没有成员路径：${input}`)
    return {
      tree: 'component',
      componentId: member[1]!,
      kind: member[2] as 'version' | 'dependency',
      id: member[3]!,
    }
  }

  const segments = text.split(/[./]/)
  if (segments.some(segment => segment.length === 0)) throw new Error(`地址无效：${input}`)
  const componentId = segments[0]!
  if (segments.length === 1) {
    if (hint === 'spec') throw new Error(`spec 前缀需要规格路径：${input}`)
    return { tree: 'component', componentId, kind: 'component' }
  }
  return { tree: 'spec', componentId, kind: 'spec', path: segments.join('/') }
}

/** 带树前缀的完整地址，例如 spec.bqc/ui/release。 */
export function qualified(tree: 'spec' | 'component' | 'case', address: string): string {
  return `${tree}.${address}`
}

/** 规格地址与点号别名的互转。 */
export function dotAlias(address: string): string {
  if (address.includes('.version/')) return address.replace('.version/', '.version.')
  if (address.includes('.dependency/')) return address.replace('.dependency/', '.dependency.')
  return address.replace(/\//g, '.')
}
