# 把现有测试挂到规格

议题：ISSUE-0009
基线版本：0.2.1

## 背景与目标

仓库里已有 9 个测试文件，覆盖事务引擎、地址解析、用例、活跃版本、归档与撤回等行为。
本议题把它们登记为用例并绑定到对应规格，让每条规格都能追溯到具体测试。

非目标：不新增测试内容，不改动测试实现，只登记绑定关系。

## 变更清单

- `component.bqc.version/0.2.2.add`
- `case.bqc/tx-suite.add`
- `case.bqc/case-suite.add`
- `case.bqc/address-suite.add`
- `case.bqc/state-suite.add`
- `case.bqc/spec-parent.add`
- `case.bqc/mcp-suite.add`
- `case.bqc/archive-suite.add`
- `case.bqc/issue-id.add`
- `case.bqc/withdraw-suite.add`

## 评审材料

### component.bqc.version/0.2.2.add

- 版本意图：只登记用例与绑定，不改规格，按 patch 递增到 0.2.2。
- 兼容性：无规格变化，既有承诺不变。
- 迁移方式：无需迁移；用例数据写入 .bqc/cases.json。
- 回滚方式：退回 0.2.1 快照并删除 cases.json 即可。

### case.bqc/tx-suite.add

- 目标：证伪事务引擎对规格、组件、用例三棵树的增删改与校验。
- 前置条件：临时工作区，组件 0.0.8，规格树含 bqc 与 bqc/ui。
- 输入：spec.add、spec.modify、spec.delete、component 版本递增、case 增删改。
- 步骤与期望：applyTxs 后的新树包含新增节点；移动后子孙路径重算；删除当前版本被拒绝。
- 失败判定：事务被静默忽略、路径未重算、错误未被抛出，任一出现即失败。
- 非目标：不覆盖 MCP 传输与 UI 渲染。
- 测试位置：tests/tx.test.ts。
- 可证伪说明：若引擎忽略未知字段仍返回成功，本用例即失败，说明校验有洞。
- 独立性：可单独执行，不依赖其他测试。

### case.bqc/case-suite.add

- 目标：证伪用例增删改、规格存在校验与状态失效规则。
- 前置条件：临时工作区与 git 仓库，规格 bqc/case 存在。
- 输入：case.add（含不存在的规格）、case.delete（无理由）、case_report passing 后改变 HEAD。
- 步骤与期望：规则不符时报错；提交变化后有效状态退回 implemented 且 stale 为真。
- 失败判定：非法用例被写入，或过期状态仍显示 passing。
- 非目标：不覆盖用例评审材料生成。
- 测试位置：tests/cases.test.ts。
- 可证伪说明：若删除无理由仍成功，说明「删除必须给理由」未被强制。
- 独立性：可单独执行。

### case.bqc/address-suite.add

- 目标：证伪斜杠与点号两种写法映射到同一地址，且名称约束生效。
- 前置条件：无，纯函数。
- 输入：bqc/ui/release、bqc.ui.release、bqc.version.0.0.9、含点或斜杠的名称。
- 步骤与期望：两种写法解析结果一致；点号别名往返一致；非法名称被拒绝。
- 失败判定：同一节点解析出两个地址，或非法名称通过校验。
- 非目标：不覆盖地址在 UI 中的展示。
- 测试位置：tests/address.test.ts。
- 可证伪说明：若 bqc.version.0.0.9 被切成四段，版本号解析即失败。
- 独立性：可单独执行。

### case.bqc/state-suite.add

- 目标：证伪活跃版本默认为当前版本、切换后持久化、失效时回退。
- 前置条件：临时工作区，无 state.json。
- 输入：setActiveVersion 切到旧版本；随后版本列表移除该版本。
- 步骤与期望：默认返回当前版本；切换后读取到旧版本；失效后回退当前版本。
- 失败判定：切换未持久化，或失效版本仍被当作活跃版本。
- 非目标：不覆盖树渲染。
- 测试位置：tests/state.test.ts。
- 可证伪说明：若失效版本仍返回，规格树会显示不存在的版本，属于真实缺陷。
- 独立性：可单独执行。

### case.bqc/spec-parent.add

- 目标：证伪旧数据里 parent 末段名会被归一化成完整路径。
- 前置条件：手工写入 parent 为 nfr 的规格快照。
- 输入：加载 0.1.0 规格树。
- 步骤与期望：nfr 的子节点数正确，所有 parent 要么为空要么指向已存在路径。
- 失败判定：出现孤儿节点，即 parent 不指向任何规格。
- 非目标：不改变新写入数据的格式。
- 测试位置：tests/normalize.test.ts。
- 可证伪说明：若归一化失效，规格树会缺子树，界面上直接可见。
- 独立性：可单独执行。

### case.bqc/mcp-suite.add

- 目标：证伪 MCP 服务的初始化、工具列表与调用。
- 前置条件：临时工作区，组件与规格已写入。
- 输入：initialize、tools/list、issue_open、issue_close_request。
- 步骤与期望：返回 serverInfo；工具列表含 issue_open 且不含 issue_approve；创建议题返回合法 id。
- 失败判定：暴露批准能力，或调用未按协议返回。
- 非目标：不覆盖 GUI 与网络异常。
- 测试位置：tests/mcp.test.ts。
- 可证伪说明：若 AI 能调用批准接口，权限边界即被打破。
- 独立性：占用随机端口，可单独执行。

### case.bqc/archive-suite.add

- 目标：证伪批准后议题进入归档且仍可按 id 追溯。
- 前置条件：临时工作区与可批准的议题。
- 输入：提交、关闭请求、批准。
- 步骤与期望：活动列表为空；归档列表包含该议题；loadIssue 返回 resolved。
- 失败判定：议题被删除，或归档后无法读取。
- 非目标：不覆盖 UI 列表刷新。
- 测试位置：tests/archive.test.ts。
- 可证伪说明：若归档后读取报「议题不存在」，追溯链即断裂。
- 独立性：可单独执行。

### case.bqc/issue-id.add

- 目标：证伪议题编号不会复用，覆盖已归档编号与损坏记录。
- 前置条件：issues 与 archive 下存在若干编号目录。
- 输入：nextIssueId 与两次 openIssue。
- 步骤与期望：最大编号递增；归档编号被跳过；同名目录不被覆盖。
- 失败判定：两次创建议题拿到同一编号。
- 非目标：不覆盖编号格式变更。
- 测试位置：tests/issue-id.test.ts。
- 可证伪说明：若编号复用，旧议题记录会被覆盖，属于数据丢失。
- 独立性：可单独执行。

### case.bqc/withdraw-suite.add

- 目标：证伪撤回是终态且立即归档。
- 前置条件：临时工作区，存在 editing 议题。
- 输入：withdrawIssue；对已撤回议题再次撤回。
- 步骤与期望：状态为 rejected；issues 下目录消失；archive 下出现记录；二次撤回报错。
- 失败判定：撤回后仍出现在活动列表，或二次撤回被允许。
- 非目标：不覆盖打回（打回回到 editing）。
- 测试位置：tests/withdraw.test.ts。
- 可证伪说明：若撤回不归档，已结束议题会一直占用待办。
- 独立性：可单独执行。

## 影响与风险

- 只新增用例数据与绑定，规格树不变，版本按 patch 递增。
- 风险：用例引用的测试文件以后若重命名，绑定会失效；目前没有自动检测。
- 风险：绑定关系依赖人工判断，可能把用例挂到错误规格上。

## 验证计划

- 执行 npm test，29 项全部通过。
- 批准后规格树中这 8 条规格应出现绿色圆点，其余仍为黄色。
- case_report 把所有用例标为 implemented 后，再手动核对其 ref 是否指向真实文件。

## 决策与备选

- 选择「测试文件即用例」而不是逐条断言登记：粒度和维护成本更平衡。
- 备选是每个测试用例函数一条记录，成本高且容易与实际代码脱节。

## 未决问题

1. 用例是否需要绑定到函数级而不是文件级？
2. 用例状态由谁刷新：测试 AI 还是人类？目前工具允许 AI 调用 case_report。
3. 是否需要在规格详情之外增加用例总览页？
