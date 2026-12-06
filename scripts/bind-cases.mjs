import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = '.bqc/issues/ISSUE-0008'
mkdirSync(join(dir, 'materials'), { recursive: true })

const cases = [
  ['bqc/tx-suite', 'spec.bqc/tx', '事务引擎测试', 'tests/tx.test.ts'],
  ['bqc/case-suite', 'spec.bqc/case', '用例功能测试', 'tests/cases.test.ts'],
  ['bqc/address-suite', 'spec.bqc/tx/address', '地址解析测试', 'tests/address.test.ts'],
  ['bqc/state-suite', 'spec.bqc/ui/version-switch', '活跃版本测试', 'tests/state.test.ts'],
  ['bqc/spec-parent', 'spec.bqc/tx/spec', '父路径归一化测试', 'tests/normalize.test.ts'],
  ['bqc/mcp-suite', 'spec.bqc/api/mcp-read', 'MCP 读取测试', 'tests/mcp.test.ts'],
  ['bqc/archive-suite', 'spec.bqc/issue/decide', '议题归档测试', 'tests/archive.test.ts'],
  ['bqc/issue-id', 'spec.bqc/issue/open', '议题编号测试', 'tests/issue-id.test.ts'],
]

const txs = [{ id: 'tx-001', tree: 'component', path: 'component.bqc.version/0.2.1', action: 'add', value: 'patch' }]
cases.forEach(([id, spec, title, ref], index) => {
  txs.push({
    id: `tx-0${String(index + 2).padStart(2, '0')}`,
    tree: 'case',
    path: `case.${id}`,
    action: 'add',
    spec,
    title,
    ref,
  })
})

writeFileSync(join(dir, 'tx', 'tx-001.json'), `${JSON.stringify(txs[0], null, 2)}\n`, 'utf8')
for (const tx of txs.slice(1)) {
  writeFileSync(join(dir, 'tx', `${tx.id}.json`), `${JSON.stringify(tx, null, 2)}\n`, 'utf8')
}

writeFileSync(join(dir, 'materials', 'cases.md'), [
  '# 把现有测试挂到规格',
  '',
  '仓库里已有的测试文件对应到各自覆盖的规格，作为第一批用例。',
  '用例只记录测试位置与绑定关系，不复制测试内容。',
  '',
  '规格树里，有绑定用例的规格显示绿色圆点，没有的显示黄色圆点。',
].join('\n'), 'utf8')

const issueFile = join(dir, 'issue.json')
const issue = JSON.parse(readFileSync(issueFile, 'utf8'))
issue.status = 'editing'
issue.materials = ['materials/why.md', 'materials/cases.md']
issue.transactions = txs.map(tx => `tx/${tx.id}.json`)
delete issue.rejection
delete issue.closeSummary
writeFileSync(issueFile, `${JSON.stringify(issue, null, 2)}\n`, 'utf8')

console.log('tx', txs.length)
