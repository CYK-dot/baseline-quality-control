/** 向 harness 暴露的工具目录。只声明，不执行。 */

export interface ToolSpec {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, { type: string; description?: string; enum?: string[]; items?: unknown; additionalProperties?: boolean }>
    required?: string[]
    additionalProperties?: boolean
  }
}

const s = (description: string) => ({ type: 'string', description })
const opt = (description: string) => ({ type: 'string', description })

export function createIssueCatalog(): ToolSpec[] {
  return [
    {
      name: 'node_get',
      description: '按地址读取节点，支持 bqc/ui/release 与 bqc.ui.release 两种写法',
      inputSchema: {
        type: 'object',
        properties: {
          address: s('节点地址，如 bqc、bqc.ui.release、bqc.version/0.0.9'),
          version: opt('规格版本，缺省为当前版本'),
          depth: { type: 'number', description: '子节点展开层数 0-2，缺省 1' },
        },
        required: ['address'],
        additionalProperties: false,
      },
    },
    {
      name: 'tx_catalog',
      description: '返回事务寻址语法：树、路径、字段与动作',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'workspace_init',
      description: '初始化 BQC 工作区：建立根组件与根规格，仅在没有 components.json 时可用',
      inputSchema: {
        type: 'object',
        properties: {
          component: s('根组件 id，只能用字母、数字、下划线与减号'),
          name: s('组件显示名称'),
          version: opt('初始版本，缺省 0.1.0'),
          specTitle: opt('根规格标题，缺省取组件名称'),
          specBody: opt('根规格正文'),
        },
        required: ['component', 'name'],
        additionalProperties: false,
      },
    },
    {
      name: 'component_list',
      description: '列出全部组件及其版本',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'component_get',
      description: '读取组件详情，默认返回当前版本的规格',
      inputSchema: {
        type: 'object',
        properties: { component: s('组件 id'), version: opt('版本号，缺省为当前版本') },
        required: ['component'],
        additionalProperties: false,
      },
    },
    {
      name: 'spec_list',
      description: '列出某组件某版本的规格树',
      inputSchema: {
        type: 'object',
        properties: { component: s('组件 id'), version: s('版本号') },
        required: ['component', 'version'],
        additionalProperties: false,
      },
    },
    {
      name: 'spec_get',
      description: '读取单个规格，可用规格 id 或路径定位',
      inputSchema: {
        type: 'object',
        properties: { component: s('组件 id'), version: s('版本号'), spec: s('规格 id 或路径') },
        required: ['component', 'version', 'spec'],
        additionalProperties: false,
      },
    },
    {
      name: 'issue_list',
      description: '列出现存议题',
      inputSchema: {
        type: 'object',
        properties: { status: opt('状态过滤：editing / pending / closing') },
        additionalProperties: false,
      },
    },
    {
      name: 'issue_get',
      description: '读取议题',
      inputSchema: {
        type: 'object',
        properties: { issueId: s('议题 id') },
        required: ['issueId'],
        additionalProperties: false,
      },
    },
    {
      name: 'case_list',
      description: '列出用例，可按规格过滤',
      inputSchema: {
        type: 'object',
        properties: { spec: opt('规格地址') },
        additionalProperties: false,
      },
    },
    {
      name: 'case_get',
      description: '读取单个用例',
      inputSchema: {
        type: 'object',
        properties: { caseId: s('用例 id') },
        required: ['caseId'],
        additionalProperties: false,
      },
    },
    {
      name: 'case_report',
      description: '刷新用例状态，不进入议题',
      inputSchema: {
        type: 'object',
        properties: {
          caseId: s('用例 id'),
          status: { type: 'string', enum: ['none', 'implemented', 'passing', 'failing'], description: '新状态' },
          commit: opt('验证提交'),
        },
        required: ['caseId', 'status'],
        additionalProperties: false,
      },
    },
    {
      name: 'issue_open',
      description: '创建议题，返回议题 id 与目录',
      inputSchema: {
        type: 'object',
        properties: {
          title: s('议题标题'),
          component: s('组件 id'),
          baseVersion: opt('基线版本，缺省为当前版本'),
          transactions: {
            type: 'array',
            description: '必须声明全部事务：树、路径、动作，以及字段或用例标识',
            items: { type: 'object', additionalProperties: true },
          },
        },
        required: ['title', 'component', 'transactions'],
        additionalProperties: false,
      },
    },
    {
      name: 'issue_submit',
      description: '提交评审，状态转为 pending',
      inputSchema: {
        type: 'object',
        properties: { issueId: s('议题 id') },
        required: ['issueId'],
        additionalProperties: false,
      },
    },
    {
      name: 'issue_close_request',
      description: '提交关闭请求，状态转为 closing，等待人类批准',
      inputSchema: {
        type: 'object',
        properties: { issueId: s('议题 id'), summary: s('关闭说明') },
        required: ['issueId', 'summary'],
        additionalProperties: false,
      },
    },
  ]
}
