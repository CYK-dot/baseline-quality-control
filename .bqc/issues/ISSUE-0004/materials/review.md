# 工作区初始化能力

议题：ISSUE-0004
基线版本：1.1.0

## 背景与目标

现状：BQC 只能加载已有工作区，没有创建入口。一个尚未使用 BQC 的仓库无法建立根组件与根规格，后续议题、事务、用例全部无从谈起。

目标：提供一次性初始化能力，建立最小可用的 BQC 工作区。

非目标：不提供「向已有工作区追加根组件」的能力；组件树目前仍是单组件模型。

## 变更清单

- `component.bqc.modify`
- `spec.bqc/store.modify`
- `spec.bqc/store/bootstrap.modify`
- `spec.bqc/api.modify`
- `spec.bqc/api/workspace-init.modify`

## 评审材料

### component.bqc.modify

- 版本意图：新增两条规格，minor 递增到 1.2.0。
- 兼容性：只新增能力，不改既有条款。
- 子组件影响：无。
- 迁移与回滚：无需迁移；回滚删除两条规格并退到 1.1.0。

### spec.bqc/store.modify

- 承诺变化：children 增加 bqc/store/bootstrap。
- 影响范围：存储类规格多一条。
- 失败语义：不影响既有文件布局。
- 非目标：不改规格快照与应用状态文件。
- 验收证据：规格树 store 下出现 bootstrap。

### spec.bqc/store/bootstrap.modify

- 承诺变化：新增初始化约束：仅一次、生成组件/快照/根规格/空用例、名称与版本合法。
- 影响范围：新建工作区的起点。
- 失败语义：重复初始化或非法输入必须报错且不留下半成品。
- 非目标：不负责迁移旧数据。
- 验收证据：tests/bootstrap.test.ts 覆盖创建、重复与非法输入。
- 测试位置：tests/bootstrap.test.ts。

### spec.bqc/api.modify

- 承诺变化：children 增加 bqc/api/workspace-init。
- 影响范围：接口层多一个初始化入口。
- 失败语义：不影响其他工具。
- 非目标：不改变审批权限。
- 验收证据：MCP 工具列表包含 workspace_init。

### spec.bqc/api/workspace-init.modify

- 承诺变化：新增 workspace_init 工具与「初始化 BQC 工作区」命令，仅在无 components.json 时可用。
- 影响范围：AI 与人都能在空仓库起步。
- 失败语义：已初始化时返回错误，不覆盖既有数据。
- 非目标：不提供批量建组件或导入功能。
- 验收证据：tests/bootstrap.test.ts；MCP 调用一次成功、二次报错。

## 影响与风险

- 新增能力，无破坏性变更。
- 风险：初始化生成的根规格正文是占位文本，需要使用者按实际承诺改写。
- 风险：初始版本固定 0.1.0 只是缺省，允许传参；若使用者直接传 1.0.0，会跳过打样期。

## 验证计划

- 批准后检查规格树：store/bootstrap 与 api/workspace-init 出现。
- 在一个空目录执行初始化命令，确认生成 components.json、快照与 cases.json。
- 重复执行命令应报错。
- 组件版本为 1.2.0，1.1.0 标记 EOS。

## 决策与备选

- 选择「初始化是唯一例外」：没有组件就不可能有议题，因此初始化不能走议题流程。
- 备选是把初始化做成 CLI，但 VS Code 与 MCP 双入口已经足够。

## 未决问题

1. 是否需要支持在已有工作区追加第二个根组件？
2. 初始化时是否应该直接生成一个「首个议题」占位？
