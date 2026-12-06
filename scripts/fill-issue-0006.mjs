import { writeFileSync } from 'node:fs'

const material = `# 统一单节点读取入口到 node_get

议题：ISSUE-0006
基线版本：1.3.0

## 背景与目标

来自另一个 DSH 会话的反馈有三点：

1. BQC 没有通过 MCP 提供初始化工作区的接口；
2. 工具列表里没有 node_get，而是 component_get、spec_get 分开；
3. 分开也就罢了，竟然没有 case_get。

逐条核对如下。

**第 1 点不是缺陷。** 初始化只对人在 VS Code 中开放（规格 `bqc/ui/init-command`）：初始化写入的是第一条承诺，AI 能直接创建就等于悄悄改承诺。MCP 永远不提供初始化入口。

**第 2、3 点是过期快照，但暴露了真实问题。** 该会话连接的 MCP 是重载前的旧进程，工具列表还是旧构建；当前进程实测 15 个工具，包含 node_get、case_get、root_info，root_info 返回 1.3.0。不过「node_get 与 component_get/spec_get/case_get 并存」确实是重复入口，同一个节点有两条读取路径，本议题取消重复。

本议题后：集合用 `*_list`，单节点一律用 `node_get`。

非目标：不改变权限边界；不提供初始化工具；不改写入接口。

## 变更清单

- \`component.bqc.modify\`
- \`spec.bqc/api/mcp-read.modify\`
- \`spec.bqc/api/mcp-node.modify\`
- \`spec.bqc/api/mcp-case.modify\`

## 评审材料

### component.bqc.modify

- 版本意图：接口收敛，minor 到 1.4.0。
- 兼容性：破坏性——删除 component_get、spec_get、case_get 三个工具。
- 子组件影响：无。
- 迁移与回滚：技能与客户端改用 node_get + *_list；回滚恢复三个工具并退到 1.3.0。

### spec.bqc/api/mcp-read.modify

- 承诺变化：只读接口分层为「集合用 *_list、单节点用 node_get」，明确不再提供三个 get。
- 影响范围：所有 MCP 客户端与技能示例。
- 失败语义：若客户端仍调用旧工具，会得到「未知工具」，必须报错而不是回落到其他工具。
- 非目标：不改变列表工具的名称与返回结构。
- 验收证据：tools/list 不含三个 get；node_get 覆盖三种地址。

### spec.bqc/api/mcp-node.modify

- 承诺变化：node_get 成为唯一单节点读取入口，支持 spec、component、case。
- 影响范围：读取路径唯一化。
- 失败语义：地址不合法时报错，不猜测类型。
- 非目标：不支持按字段名单独查询。
- 验收证据：tests/mcp.test.ts 用 node_get 读取用例。

### spec.bqc/api/mcp-case.modify

- 承诺变化：用例只保留 case_list 与 case_report，单用例读取走 node_get。
- 影响范围：用例接口从三个减到两个。
- 失败语义：调用 case_get 返回未知工具。
- 非目标：不改变 case_report 的状态语义。
- 验收证据：tools/list 不含 case_get。

## 影响与风险

- 破坏性：三个 get 工具删除，旧客户端与旧技能示例会失败；需要同步技能文档。
- 风险：AI 若按旧记忆调用 spec_get，会报未知工具；错误信息应足够明确。
- 风险：node_get 需要地址前缀（spec./component./case.），客户端要会拼地址。

## 验证计划

- tools/list 恰含 12 个工具：root_info、tx_catalog、node_get、component_list、spec_list、case_list、case_report、issue_list、issue_get、issue_open、issue_submit、issue_close_request。
- node_get 分别读取 spec、component、case 成功。
- 组件版本 1.4.0，1.3.0 标记 EOS。

## 决策与备选

- 选择删除而不是保留废弃别名：两套入口会长期漂移，删干净才能逼迫客户端迁移。
- 备选是保留 get 作为 node_get 的薄包装，但「一个节点两条读取路径」的问题依旧。

## 未决问题

1. 是否需要在未知工具的错误信息里提示「请改用 node_get」？
2. 技能与 DSH 工具缓存如何强制刷新？
`

writeFileSync('.bqc/issues/ISSUE-0006/materials/review.md', material, 'utf8')
console.log('material filled')
