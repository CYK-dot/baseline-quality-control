# 工作区初始化能力

议题：ISSUE-0004
基线版本：1.1.0

## 背景与目标

打回意见：初始化接口是否同时对 VS Code GUI 与 Harness MCP 开放？

结论：**只对人开放**。初始化写入的是第一条承诺（根规格），如果 AI 能通过 MCP 直接创建，就等于「悄悄改承诺」。因此删除 MCP 的 workspace_init，仅保留 VS Code 命令，并要求二次确认。

非目标：不提供向已有工作区追加根组件；不提供 MCP 初始化入口。

## 变更清单

- `component.bqc.modify`
- `spec.bqc/store.modify`
- `spec.bqc/store/bootstrap.modify`
- `spec.bqc/ui.modify`
- `spec.bqc/ui/init-command.modify`

## 评审材料

### component.bqc.modify

- 版本意图：新增两条规格并明确初始化边界，minor 到 1.2.0。
- 兼容性：不改变既有条款；MCP 工具集合有变化（少一个写入口）。
- 子组件影响：无。
- 迁移与回滚：无需迁移；回滚删除两条规格并退到 1.1.0。

### spec.bqc/store.modify

- 承诺变化：children 增加 bqc/store/bootstrap。
- 影响范围：存储规格多一条。
- 失败语义：不影响既有文件布局。
- 非目标：不改快照与状态文件。
- 验收证据：规格树 store 下出现 bootstrap。

### spec.bqc/store/bootstrap.modify

- 承诺变化：初始化仅一次，生成组件、快照、根规格与空用例；名称与版本必须合法。
- 影响范围：空工作区的起点。
- 失败语义：重复初始化或非法输入报错且不留半成品。
- 非目标：不负责数据迁移。
- 验收证据：tests/bootstrap.test.ts。
- 测试位置：tests/bootstrap.test.ts。

### spec.bqc/ui.modify

- 承诺变化：children 增加 bqc/ui/init-command。
- 影响范围：界面规格多一条。
- 失败语义：不影响其他视图。
- 非目标：不改变三棵树与面板。
- 验收证据：命令出现在命令面板。

### spec.bqc/ui/init-command.modify

- 承诺变化：初始化只对人在 VS Code 开放，二次确认后执行；MCP 不提供写入口。
- 影响范围：AI 无法代劳初始化，必须指导使用者执行。
- 失败语义：若 MCP 出现初始化工具，即视为违反本规格。
- 非目标：不限制人通过命令行脚本直接改文件。
- 验收证据：tests/mcp.test.ts 断言工具列表不含 workspace_init；命令带确认框。

## 影响与风险

- 收窄能力：AI 不能自动化初始化，需要人点一次命令。
- 风险：使用者可能不知道要先初始化；错误信息应提示先执行初始化。
- 风险：如果未来要支持 AI 初始化，必须先修改本规格并说明审批方式。

## 验证计划

- MCP tools/list 不含 workspace_init。
- VS Code 命令「初始化 BQC 工作区」输入 id 与名称后弹出确认框。
- 空目录初始化成功；重复执行报错。
- 组件版本为 1.2.0，1.1.0 标记 EOS。

## 决策与备选

- 选择只对人开放：与「AI 可以改代码，但不能悄悄改承诺」一致。
- 备选是 MCP 开放但要求人工审批初始化，需要在没有工作区时先建立审批通道，成本更高。

## 未决问题

1. 是否需要在 AI 技能里明确「初始化请让人执行」？
2. 未来多组件工作区是否需要「追加根组件」的人工命令？
