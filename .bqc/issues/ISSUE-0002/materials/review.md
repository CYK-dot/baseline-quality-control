# 恢复 MCP 与归档看护用例

议题：ISSUE-0002
基线版本：1.0.1

## 背景与目标

1.0.1 时因测试缺失下线了 mcp-suite 与 archive-suite，api/mcp-read 与 issue/archive 退回黄点。现在补了两组测试，重新登记用例恢复看护。

非目标：不改规格，不改实现行为。

## 变更清单

- `component.bqc.modify`
- `case.mcp-suite.modify`
- `case.archive-suite.modify`

## 评审材料

### component.bqc.modify

- 版本意图：只恢复用例绑定，无规格变化，patch 递增到 1.0.2。
- 兼容性：无破坏。
- 子组件影响：无。
- 迁移与回滚：无需迁移；回滚把 versions 恢复为 1.0.1。

### case.mcp-suite.modify

- 目标：证伪 MCP 协议边界：能初始化、能列出工具、不暴露审批能力。
- 绑定规格：bqc/api/mcp-read。
- 前置条件：临时工作区，组件与规格已写入；随机端口启动服务。
- 输入：initialize、tools/list、node_get(case.escape)、unknown 工具。
- 步骤与期望：初始化返回 bqc；工具列表含 issue_open 且不含 issue_approve / issue_reject；node_get 返回用例字段；未知工具返回错误文本。
- 失败判定：暴露审批工具，或协议响应不可解析。
- 非目标：不覆盖 VS Code 侧命令与真实端口 8721。
- 测试位置：tests/mcp.test.ts。
- 可证伪说明：若 AI 能调用审批工具，人工审批门禁即失效。
- 独立性：使用端口 0，可单独执行。

### case.archive-suite.modify

- 目标：证伪批准执行事务并归档、打回退回编辑态且不落地。
- 绑定规格：bqc/issue/archive、bqc/issue/decide。
- 前置条件：临时工作区，含 1.0.0 规格快照。
- 输入：创建议题改标题 → 提交 → 关闭请求 → 批准；另一议题走打回。
- 步骤与期望：批准后规格标题变化、issues 下目录消失、archive 下可读、状态 resolved；打回后状态 editing、记录原因、规格不变。
- 失败判定：事务未落地、议题被删除或打回仍落地。
- 非目标：不覆盖版本递增与发行提交。
- 测试位置：tests/archive.test.ts。
- 可证伪说明：若归档后 loadIssue 报不存在，追溯链断裂。
- 独立性：可单独执行。

## 影响与风险

- api/mcp-read 与 issue/archive 将恢复绿点。
- 风险：mcp.test 使用随机端口，CI 并发时无冲突；但会启动本地 HTTP 服务。
- 风险：archive.test 覆盖的是核心审批路径，若失败说明引擎有回归。

## 验证计划

- npm test 应 34 项全部通过。
- 批准后规格树这两条应为绿点。
- 确认组件版本 1.0.2，1.0.1 标记 EOS。

## 决策与备选

- 选择恢复原有用例 id，而不是新造 id，保持历史可读。
- 备选是把两个测试合并成一个文件，但协议与归档关注点不同，分开更清楚。

## 未决问题

1. MCP 测试是否需要覆盖真实端口 8721 的启动路径？
2. 归档测试是否要覆盖「批准失败时议题保持 closing」？
