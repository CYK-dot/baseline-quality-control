---
name: bqc-basis
description: 当需要理解 BQC 的规格、议题与事务理念，或需要通过 MCP 工具查阅组件、规格与议题时使用。
---

# BQC 基础

BQC（Baseline QC）是规格基线与裁决工具，目标只有一句：**AI 可以改代码，但不能悄悄改承诺。**

## 三个核心概念

- **规格是可验证承诺**：说明前提、必须产生的结果、失败方式与明确不做的事。功能规格描述做什么，非功能规格描述做得怎样；两者同树、同规则。
- **议题是裁决载体**：一次规格争议的完整上下文，包含背景、选项、影响、风险、相关对话等材料，以及若干裁决事务。
- **事务是唯一变更单位**：新增、修改、删除、移动规格，递增版本，变更组件引用，都写在议题事务里；批准时整体生效。

## 用 MCP 查询

先查组件，再查其版本下的规格或议题：

- `component_list`：列出全部组件及版本。
- `component_get`：参数 `component`，可选 `version`；读取组件详情。
- `spec_list`：参数 `component`、`version`；列出该版本规格树。
- `spec_get`：参数 `component`、`version`、`spec`；读取单条规格。
- `issue_list`：可选 `status`；列出现存议题。
- `issue_get`：参数 `issueId`；读取议题材料与事务。
- `issue_open`：参数 `title`、`component`、`baseVersion`；创建议题并返回目录。
- `issue_submit`：参数 `issueId`；提交评审，状态转 `pending`。
- `issue_close_request`：参数 `issueId`、`summary`；提交关闭请求，状态转 `closing`。

## 边界

AI 只能发起议题、提交评审、提交关闭请求，**没有批准权限**。批准与打回由人类在 VS Code 中完成。

对 `.bqc` 下的规格树、组件树与已关闭议题不得直接修改；未关闭议题的材料与事务可以按议题目录内的文件方式补充。
