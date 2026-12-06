# 登记用例：补齐引擎、模板与存储覆盖

议题：ISSUE-0001
基线版本：1.0.0

## 背景与目标

1.0.0 重写后，用例仍是旧路径与旧文件，其中 4 条指向已删除的测试文件（tx、cases、mcp、archive）。本议题把用例重新登记到现存的测试文件，并为新引擎、模板与存储补上绑定。

非目标：不新增测试代码，不覆盖尚无测试的行为（MCP 协议、归档审批已删除对应测试，本次一并下线，等测试回来再登记）。

## 变更清单

- `component.bqc.modify`
- `case.tx-suite.modify`
- `case.case-suite.modify`
- `case.mcp-suite.delete`
- `case.archive-suite.delete`
- `case.create-node.modify`
- `case.delete-node.modify`
- `case.validate-shapes.modify`
- `case.version-current.modify`
- `case.template-match.modify`
- `case.material-consistency.modify`
- `case.dsh-install.modify`
- `case.active-version.modify`

## 评审材料

### component.bqc.modify

- 版本意图：只登记用例与修正绑定，无规格变化，patch 递增到 1.0.1。
- 兼容性：不改规格，不破坏既有承诺。
- 子组件影响：无。
- 迁移与回滚：无需迁移；回滚只需把 versions 恢复为 1.0.0。

### case.tx-suite.modify

- 目标：证伪事务引擎对字段的增删改与校验。
- 绑定规格：bqc/tx/action，事务动作与字段替换语义。
- 前置条件：临时工作区，组件 1.0.0。
- 输入：两条事务建节点、容器字段整体替换、非法形状。
- 步骤与期望：applyTxs 后节点字段正确；非法形状报错。
- 失败判定：非法字段被接受，或替换后残留旧值。
- 非目标：不覆盖 UI 与 MCP。
- 测试位置：tests/engine.test.ts。
- 可证伪说明：若引擎容忍单值字段给数组，规格「modify 只能改字段」即失败。
- 独立性：可单独执行。

### case.case-suite.modify

- 目标：证伪用例状态只读与多规格约束。
- 绑定规格：bqc/tx/case-status。
- 前置条件：存在一个绑定规格的用例节点。
- 输入：事务写 status；两个不同组件的规格。
- 步骤与期望：写 status 被拒绝；跨组件绑定被拒绝。
- 失败判定：status 被事务改写，或跨组件用例通过校验。
- 非目标：不覆盖 case_report。
- 测试位置：tests/engine.test.ts。
- 可证伪说明：若事务能改 status，状态刷新就不再唯一。
- 独立性：可单独执行。

### case.mcp-suite.delete

- 删除理由：MCP 协议测试文件已删除，绑定失效。
- 覆盖缺口：bqc/api/mcp-read 暂时失去用例，规格树会变黄点；等协议测试补回后重新登记。

### case.archive-suite.delete

- 删除理由：归档审批测试文件已删除，绑定失效。
- 覆盖缺口：bqc/issue/archive 暂时失去用例，等归档测试补回后重新登记。

### case.create-node.modify

- 目标：证伪「新增节点必须两条事务」。
- 绑定规格：bqc/tx/create-node。
- 前置条件：组件与根规格存在。
- 输入：只挂 children 不写子节点字段；两条事务完整创建。
- 步骤与期望：前者执行后校验报缺少标题；后者成功且标题正确。
- 失败判定：只挂 children 也能通过，说明空壳节点可以进入基线。
- 非目标：不覆盖删除。
- 测试位置：tests/engine.test.ts。
- 可证伪说明：若空壳能落地，规格树会出现无标题节点。
- 独立性：可单独执行。

### case.delete-node.modify

- 目标：证伪删除约束：有子节点不可删、从 children 摘除不等于删除。
- 绑定规格：bqc/tx/delete-node。
- 前置条件：父规格下有一个子规格。
- 输入：直接删父节点；把 children 改为空。
- 步骤与期望：前者报存在子规格；后者报非根规格必须有父节点。
- 失败判定：任一情况被接受，都会产生孤儿节点。
- 非目标：不覆盖用例删除。
- 测试位置：tests/engine.test.ts。
- 可证伪说明：若摘除 children 即成功，树会出现第二个根。
- 独立性：可单独执行。

### case.validate-shapes.modify

- 目标：证伪执行前形状校验与执行后不变量校验。
- 绑定规格：bqc/tx/validate。
- 前置条件：根规格存在。
- 输入：单值字段给数组、多值字段给标量、必填缺失。
- 步骤与期望：三类输入分别被拒绝且错误信息指出字段与原因。
- 失败判定：任一非法输入通过校验。
- 非目标：不覆盖业务规则。
- 测试位置：tests/engine.test.ts。
- 可证伪说明：若形状不校验，写入的数据会污染快照。
- 独立性：可单独执行。

### case.version-current.modify

- 目标：证伪当前版本等于最高 SemVer。
- 绑定规格：bqc/tx/version-current。
- 前置条件：版本列表含 1.0.0 与 1.1.0。
- 输入：整体替换 versions。
- 步骤与期望：currentVersion 变为 1.1.0，且不单独存储。
- 失败判定：currentVersion 与列表不一致，或需要额外字段维护。
- 非目标：不覆盖发行提交。
- 测试位置：tests/engine.test.ts。
- 可证伪说明：若 currentVersion 可漂移，规格快照就无法定位。
- 独立性：可单独执行。

### case.template-match.modify

- 目标：证伪模板按节点类型与动作匹配、工作区可覆盖。
- 绑定规格：bqc/review/template。
- 前置条件：空工作区；写入 .bqc/templates/spec.modify.md。
- 输入：case、component、未知类型；带 match 的覆盖模板。
- 步骤与期望：分别命中内置用例与版本模板；覆盖文件优先；小节标题为地址加动作。
- 失败判定：命中错误模板或覆盖无效。
- 非目标：不覆盖材料填写。
- 测试位置：tests/templates.test.ts。
- 可证伪说明：若覆盖无效，团队无法调整评审口径。
- 独立性：可单独执行。

### case.material-consistency.modify

- 目标：证伪提交评审时材料与事务必须一致。
- 绑定规格：bqc/review/material。
- 前置条件：已创建议题并生成材料。
- 输入：删除材料；材料不含事务标题。
- 步骤与期望：两种情况都被拒绝，错误信息列出缺失项。
- 失败判定：材料缺失仍可提交。
- 非目标：不覆盖材料内容质量。
- 测试位置：tests/material.test.ts。
- 可证伪说明：若材料与事务可脱节，评审对象就不明确。
- 独立性：可单独执行。

### case.dsh-install.modify

- 目标：证伪 DSH 安装与卸载的幂等与清理。
- 绑定规格：bqc/skill/dsh。
- 前置条件：临时 DSH 目录与 profile。
- 输入：安装两次、卸载。
- 步骤与期望：安装写出技能与托管块，重复安装不重复；卸载移除托管块并保留备份。
- 失败判定：残留托管块或覆盖用户手写配置。
- 非目标：不覆盖 DSH 本体行为。
- 测试位置：tests/dsh.test.ts。
- 可证伪说明：若卸载残留，用户的 profile 会长期被占用。
- 独立性：可单独执行。

### case.active-version.modify

- 目标：证伪活跃版本持久化与失效回退。
- 绑定规格：bqc/store/state。
- 前置条件：无 state.json。
- 输入：切换到旧版本；版本列表移除该版本。
- 步骤与期望：默认当前版本；切换后持久化；失效回退当前版本。
- 失败判定：失效版本仍被当作活跃版本。
- 非目标：不覆盖树渲染。
- 测试位置：tests/state.test.ts。
- 可证伪说明：若失效版本仍返回，规格树会显示不存在的版本。
- 独立性：可单独执行。

## 影响与风险

- 规格树：以上 10 条规格将由黄点变绿点；mcp-read 与 issue/archive 退回黄点。
- 风险：evidence 粒度是测试文件而非测试函数，一个文件覆盖多条规格时无法精确定位。
- 风险：删除两条用例会让两个规格失去看护，需要后续补测试。

## 验证计划

- 批准后执行 npm test，确认全部测试通过。
- 检查规格树：tx/create-node、tx/delete-node、tx/validate、tx/version-current、review/template、review/material、skill/dsh、store/state 变绿。
- 确认 mcp-read 与 issue/archive 为黄点。
- 确认组件版本为 1.0.1，1.0.0 标记 EOS。

## 决策与备选

- 选择删除失效绑定而不是把 ref 改成不相关文件：宁可显示没有看护，也不要虚假覆盖。
- 备选是把用例 ref 直接指向 engine.test.ts，但那会让两条规格看起来有条目覆盖，实际没有。

## 未决问题

1. 是否要为 MCP 协议与归档审批补测试，再恢复用例？
2. 用例粒度是否需要从文件细化到测试函数？
