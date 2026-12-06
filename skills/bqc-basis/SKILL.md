---
name: bqc-basis
description: 当需要理解 BQC 的规格、议题与事务理念，或需要通过 MCP 工具查阅组件、规格与议题时使用。
---

# BQC 基础

BQC（Baseline QC）是规格基线与裁决工具，目标只有一句：**AI 可以改代码，但不能悄悄改承诺。**

## 三个核心概念

- **规格是可验证承诺**：说明前提、必须产生的结果、失败方式与明确不做的事。功能规格描述做什么，非功能规格描述做得怎样；两者同树、同规则。
- **议题是裁决载体**：一次规格争议的完整上下文，包含背景、选项、影响、风险、相关对话等材料，以及若干裁决事务。
- **事务是唯一变更单位**：事务是「节点 + modify/delete + 字段」，一次可改一个或多个字段，多值字段整体替换；批准时整体生效。

## 用 MCP 查询

**每一次 MCP 调用都必须传 `root`**：根组件路径，也就是包含 `.bqc` 的目录。MCP 服务无状态，不绑定任何目录，调谁就服务谁；不传会直接报错。

```json
{ "root": "C:/my/project", "component": "bqc", "version": "1.0.0" }
```

- `root_info`：参数 `root`；返回该路径下的组件与版本，可先用来确认路径是否正确。
- `component_list`：列出该根组件路径下的全部组件及版本。
- `component_get`：参数 `root`、`component`，可选 `version`。
- `spec_list`：参数 `root`、`component`、`version`；列出该版本规格树。
- `spec_get`：参数 `root`、`component`、`version`、`spec`。
- `node_get`：参数 `root`、`address`（`spec.bqc/x`、`component.bqc`、`case.escape`）。
- `case_list` / `case_get` / `case_report`：参数 `root`；用例可绑定多个规格，绑定多于一个会标记多规格。
- `issue_list` / `issue_get`：参数 `root`。
- `issue_open`：参数 `root`、`title`、`component`、`transactions`；**必须声明全部事务**，插件据此生成评审材料。
- `issue_submit` / `issue_close_request`：参数 `root`、`issueId`。

事务形如：

```json
{ "id": "tx-001", "node": "spec.bqc/ui", "action": "modify", "fields": { "children": ["bqc/ui/release"] } }
{ "id": "tx-002", "node": "spec.bqc/ui/release", "action": "modify", "fields": { "title": "发版流程" } }
```

新增规格节点需要两条事务：父节点 `children` 追加路径，再给新节点写字段。

## 边界

AI 只能发起议题、提交评审、提交关闭请求，**没有批准权限**。批准与打回由人类在 VS Code 中完成。

对 `.bqc` 下的规格树、组件树与已关闭议题不得直接修改；未关闭议题的材料与事务可以按议题目录内的文件方式补充。
