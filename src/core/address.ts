/** 名称约束与带前缀地址。节点地址解析见 nodes.ts。 */

export const NAME_PATTERN = /^[A-Za-z0-9_-]+$/

export function validName(name: string): boolean {
  return NAME_PATTERN.test(name)
}

export function assertName(name: string, what: string): void {
  if (!validName(name)) throw new Error(`${what}名称只能用字母、数字、下划线与减号：${name}`)
}

/** 带节点类型前缀的地址，例如 spec.bqc/ui/release。 */
export function qualified(type: 'spec' | 'component' | 'case', path: string): string {
  return `${type}.${path}`
}
