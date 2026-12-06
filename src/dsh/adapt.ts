/** DSH 适配：把 MCP 条目与技能装进本机 DSH，可逆。 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const BEGIN = '# >>> baseline-qc:managed >>>'
const END = '# <<< baseline-qc:managed <<<'

export const SKILL_NAMES = ['bqc-basis', 'bqc-design', 'bqc-develop', 'bqc-test'] as const
export const MARKER_FILE = '.bqc-install.json'

export interface InstallRecord {
  profile: string
  patchFile: string
  skillsDir: string
  skills: string[]
  url: string
  installedAt: string
}

export function buildBlock(url: string): string {
  return [
    BEGIN,
    '- insert:',
    '    - id: bqc-mcp',
    "      name: '@deepseek-ai/dsh-mcp-client'",
    '      config:',
    '        serverName: bqc',
    '        transport: streamable-http',
    `        url: ${url}`,
    END,
    '',
  ].join('\n')
}

/** 已有托管块则整体替换，否则追加到文件末尾。 */
export function upsertBlock(text: string, url: string): string {
  const block = buildBlock(url).trimEnd().split('\n')
  const lines = text.split(/\r?\n/)
  const begin = lines.findIndex(line => line.trim() === BEGIN)
  const end = lines.findIndex(line => line.trim() === END)
  if (begin !== -1 && end > begin) {
    return [...lines.slice(0, begin), ...block, ...lines.slice(end + 1)].join('\n')
  }
  const base = text.replace(/\s*$/, '')
  return `${base}${base ? '\n' : ''}${block.join('\n')}\n`
}

/** 移除托管块；没有则原样返回。 */
export function removeBlock(text: string): string {
  const lines = text.split(/\r?\n/)
  const begin = lines.findIndex(line => line.trim() === BEGIN)
  const end = lines.findIndex(line => line.trim() === END)
  if (begin === -1 || end <= begin) return text
  const rest = [...lines.slice(0, begin), ...lines.slice(end + 1)]
  return `${rest.join('\n').replace(/\s*$/, '')}\n`
}

export function hasBlock(text: string): boolean {
  return text.includes(BEGIN)
}

export function resolveDshHome(configured?: string): string {
  const value = configured?.trim()
  if (value) return value.replace(/^~(?=$|[\\/])/, homedir())
  return join(homedir(), '.dsh')
}

/** 列出带 cordis.patch.yml 的 profile。 */
export function listProfiles(home: string): string[] {
  const profiles = join(home, 'profiles')
  if (!existsSync(profiles)) return []
  return readdirSync(profiles, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .filter(name => existsSync(join(profiles, name, 'cordis.patch.yml')))
}

export function resolveProfile(home: string, configured?: string): string {
  if (configured?.trim()) {
    const dir = join(home, 'profiles', configured.trim())
    if (!existsSync(dir)) throw new Error(`DSH profile 不存在：${dir}`)
    return dir
  }
  const candidates = listProfiles(home)
  if (candidates.length === 1) return join(home, 'profiles', candidates[0]!)
  if (candidates.length === 0) throw new Error('未找到可用的 DSH profile，请在设置 bqc.dsh.profile 中指定')
  throw new Error(`检测到多个 DSH profile：${candidates.join('、')}`)
}

function readMarker(home: string): InstallRecord | undefined {
  const file = join(home, MARKER_FILE)
  if (!existsSync(file)) return undefined
  return JSON.parse(readFileSync(file, 'utf8')) as InstallRecord
}

export function installToDsh(input: {
  home: string
  profile: string
  skillsSource: string
  url: string
}): InstallRecord {
  const patchFile = join(input.profile, 'cordis.patch.yml')
  if (!existsSync(patchFile)) throw new Error(`未找到 DSH 配置：${patchFile}`)

  const skillsDir = join(input.home, 'skills')
  mkdirSync(skillsDir, { recursive: true })

  const installed: string[] = []
  for (const name of SKILL_NAMES) {
    const source = join(input.skillsSource, name)
    if (!existsSync(source)) throw new Error(`扩展缺少技能目录：${source}`)
    const target = join(skillsDir, name)
    rmSync(target, { recursive: true, force: true })
    cpSync(source, target, { recursive: true })
    installed.push(name)
  }

  const original = readFileSync(patchFile, 'utf8')
  writeFileSync(`${patchFile}.bqc-backup`, original, 'utf8')
  writeFileSync(patchFile, upsertBlock(original, input.url), 'utf8')

  const record: InstallRecord = {
    profile: input.profile,
    patchFile,
    skillsDir,
    skills: installed,
    url: input.url,
    installedAt: new Date().toISOString(),
  }
  writeFileSync(join(input.home, MARKER_FILE), `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  return record
}

export function uninstallFromDsh(home: string): { removedSkills: string[]; patchFile: string } {
  const record = readMarker(home)
  if (!record) throw new Error('未找到 BQC 的安装记录，无法安全卸载。')

  const removedSkills: string[] = []
  for (const name of record.skills) {
    if (!SKILL_NAMES.includes(name as (typeof SKILL_NAMES)[number])) continue
    const dir = join(record.skillsDir, name)
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true })
      removedSkills.push(name)
    }
  }

  if (existsSync(record.patchFile)) {
    const current = readFileSync(record.patchFile, 'utf8')
    if (hasBlock(current)) writeFileSync(record.patchFile, removeBlock(current), 'utf8')
  }

  rmSync(join(home, MARKER_FILE), { force: true })
  return { removedSkills, patchFile: record.patchFile }
}

export function dshStatus(home: string): { installed: boolean; url?: string; skills: string[] } {
  const record = readMarker(home)
  return { installed: record !== undefined, url: record?.url, skills: record?.skills ?? [] }
}
