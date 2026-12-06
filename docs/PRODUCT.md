# Baseline QC

面向 AI 辅助开发的规格基线与裁决工具。

解决两个真实问题：

- AI 修复 A 时破坏已有的 B。
- AI 擅自改变行为、做出架构决策，直到使用时才暴露。

一句话：**AI 可以改代码，但不能悄悄改承诺。**

## 1. 概念

### 1.1. 规格

规格是项目落地的最终验收点和落脚点：一份可被验证的承诺，说明在什么前提下必须产生什么结果、失败时怎样失败、明确不做什么。

规格分两类：

- **功能规格**：系统做什么。
- **非功能规格**：系统做得怎样——性能、安全、可靠性、可用性、可维护性等。

两类规格遵守同一套规则：同在一棵树、同样可验证、同样需要裁决才能变更。

铁律——一个已发行的版本不允许出现：

- 有实现却没有规格覆盖；
- 规格声称了却没有实现；
- 规格与实现描述不一致。

### 1.2. 规格树

按层次组织的规格集合。**所有节点都是同一类规格，描述方式完全一致，差别只在层次**：枝节点是较粗粒度的具体行为，叶节点是较细粒度的具体行为。

示例：车能刹车；刹车进一步分为脚刹、手刹。「车.刹车」和「车.刹车.手刹」都是具体行为，只有粗细之分，不是条件与实现的关系。

一个节点成立，取决于它自身及其子节点全部成立。

规格树不是 WBS，也不是代码目录。

### 1.3. 版本

采用 SemVer（`MAJOR.MINOR.PATCH`），有三种状态：**开发中**、**已发行**、**停止维护**。

增量规则：

- 规格不变 → `PATCH`
- 规格变更 → `MINOR`
- 规格大改 → `MAJOR`

### 1.4. 版本树

记录项目引用了哪些子项目、子项目又引用了什么、各自使用哪个版本。版本树与规格树并列，都是版本的组成部分。界面上按组件呈现，称组件树。

### 1.5. 议题

一次规格争议的完整上下文，包含议题材料和若干裁决事务。

议题材料属于议题：背景、选项、影响、风险、相关对话。

### 1.6. 裁决事务

议题下的可执行操作，用 JSON 表示，能被工具直接阅读并执行。类型包括：

- 新增规格
- 修改规格
- 删除规格
- 移动规格
- 递增版本
- 变更组件引用

一个议题可以包含多个裁决事务，一次裁决整体生效。格式见 4.3。

---

## 2. 周边角色

| 角色 | 职责 |
|---|---|
| VS Code 扩展 | 唯一写入者；浏览、通知、状态机、事务执行、版本递增 |
| MCP 服务 | 由扩展提供，向 AI 暴露只读查询与事务操作 |
| DSH 等 Harness | 编码执行；偏离拦截；发起议题；承载裁决对话 |

---

## 3. 核心流程

### 3.1. VSCode侧

#### 3.1.1. 浏览

vscode主界面分为三栏，最左侧的活动栏、侧边栏，以及编辑器区。
插件在活动栏提供一个新的按钮。按下后进入bqc视图，该视图的侧边栏提供3个可折叠的子项：
1. 组件树。可通过树形结构看到当前组件的树状关系及其当前所在的版本、状态。点击任意一个组件可在编辑器区新增一个标签页，查看该组件的详细信息，含版本等。
2. 规格树。可选择版本树上任何一个组件查看其规格。点击某个规格后可在编辑器区新增一个标签页，查看规格的详细内容。
3. 待关闭议题。每个议题一个项目。点击后在编辑区新增一个标签页，展示其包含的每个裁决事务，以及议题材料的链接。点击后跳转到对应的markdown。

#### 3.1.2. 查看组件详情

该标签页主要展示组件的介绍、版本列表。可通过下拉框选择具体版本，查看该版本的简述、下有哪些子组件（含版本）、规格、哪些议题等。
点击某个组件/规格/议题后，会新增对应的标签页并跳转。

#### 3.1.3. 查看规格详情

该标签页主要展示规格的元信息。包含规格编号、所属组件、简述、父规格/子规格列表等。以及涉及该规格的议题。
由于同一个规格在不同版本中可能有不同表述，因此该标签页也需要提供组件版本下拉框，选择具体的版本。

#### 3.1.4. 查看议题详情

该标签页主要展示某个议题的元信息。包含议题状态、涉及组件及其版本、涉及规格等。

处于关闭请求状态时，该页提供批准与打回（见 3.2.5）。

#### 3.1.5. 编辑和修改

暂不在vscode侧提供编辑功能。所有内容在vscode侧都是只读的。

插件不提供编辑界面；未关闭议题的材料与事务仍可用编辑器直接修改。

### 3.2. harness工具侧

#### 3.2.1. 浏览

提供MCP工具和bqc-basis技能，供AI了解bqc的理念，以及基于MCP工具查阅组件树、规格树、议题等。
能查阅的东西和人类开发者在VScode侧能看到的东西一致。只不过使用的方式不同而已。

#### 3.2.2. 开发与测试

提供bqc-design/bqc-develop/bqc-test技能，供AI了解如何在bqc的理念下开展设计/开发/测试等。
此过程AI对bqc也是只读的。

#### 3.2.3. 议题发起

在设计/开发/测试等阶段中，若AI识别到规格树或组件树要变更，能主动发起议题，并准备好恰当的材料。例如
1. AI承接了需求，并从需求中提取出了若干规格，需要连同设计文档一起发起议题，供人类参与评审。
2. AI开发过程中，发现设计存在问题，规格无法同时满足，因此需要发起议题做裁决，重新审视设计。
3. AI测试过程中，发现预期的性能规格无法达成，且开发侧的AI反馈无法修复，因此需要发起议题裁决变更规格。
4. 等等等。

#### 3.2.4. 议题裁决

议题的裁决不发生在vscode中，而发生在harness工具中。bqc不为harness工具提供标准化的裁决流程，而应由下游使用者自行定制。
> 例如，定制一个dsh-bqc插件，专门封装对话fork、上下文提取等能力，对dsh使用者提供可视化的裁决体验。
> 又例如极简化方案：AI在提出议题后停止，人类手动fork对话，在新fork出的对话中与AI交流，完成裁决。

#### 3.2.5. 议题关闭

1. AI 依据裁决结论修改议题下的事务，调用 `issue_close_request` 提交关闭请求，状态转为 `closing`，事务冻结。
2. 人类在 vscode 中检视事务与材料。
3. 批准则插件执行事务并归档；打回则退回 `pending`，重新回到裁决。

本插件只内置这一次人工确认，不提供可配置的审批策略；更复杂的门禁由下游定制。

#### 3.2.6. 编辑和修改

无论是AI还是人类，原则上都没有权限直接修改./bqc下的两颗树以及关闭的议题。唯一有变更权限的只有插件本身，通过议题关闭触发修改。
> 当然，这只是软约束。插件无法从本质上拦截AI/人类硬编码修改其json元信息。

但AI和人类有权限修改./bqc/issues/${某个议题}下尚未关闭议题的事务、评审材料等。

---

## 4. 0层接口

本插件对外只暴露三类接口：MCP 工具、议题与事务格式、vscode 命令。规格树、版本树与议题归档属于内部状态，不在此定义。

### 4.1. MCP工具

| 工具 | 用途 | 参数 |
|---|---|---|
| `component_list` | 列出全部组件 | — |
| `component_get` | 读取组件详情 | `component`, `version?` |
| `spec_list` | 列出规格 | `component`, `version` |
| `spec_get` | 读取规格 | `component`, `version`, `spec` |
| `issue_list` | 列出现存议题 | `status?` |
| `issue_get` | 读取议题 | `issueId` |
| `issue_open` | 创建议题，返回议题目录 | `title`, `component`, `baseVersion` |
| `issue_submit` | 提交评审，状态转为 `pending` | `issueId` |
| `issue_close_request` | 提交关闭请求，状态转为 `closing` | `issueId`, `summary` |

`issue_open` 创建议题目录后，AI 以文件方式补充材料与事务，再调用 `issue_submit`。
`issue_submit` 之后仍可继续修改材料与事务，直到提交关闭请求。
关闭由人类在 vscode 中批准或打回，AI 无批准权限。
所有工具返回统一结果：成功带数据，失败带错误码与原因。

### 4.2. 议题schema

`issues/<issueId>/issue.json`：

```json
{
  "id": "ISSUE-0001",
  "title": "支持导出 CSV",
  "component": "app",
  "baseVersion": "1.4.2",
  "status": "editing",
  "materials": ["materials/background.md"],
  "transactions": ["tx/tx-001.json"],
  "closeSummary": "按裁决新增 CSV 导出，删除 Excel 导出"
}
```

- `status`：`editing`、`pending`、`closing`、`resolved`、`rejected`
- `materials`、`transactions`：相对议题目录的路径
- `closeSummary`：提交关闭请求时写入
- 材料为 markdown，内容不限

### 4.3. 事务schema

事务写在 `tx/<txId>.json`，通用字段为 `id` 与 `type`。执行只依据字段，不解析规格正文。
规格以 `specId` 标识身份，`target` 只表示当前路径，形如 `app/car/brake/handbrake`。

**spec.add**

```json
{ "id": "tx-001", "type": "spec.add", "specId": "spec-handbrake", "parent": "spec-brake", "target": "app/car/brake/handbrake", "payload": "payloads/tx-001.md" }
```

`parent` 为父规格的 `specId`，根级为 `null`。`payload` 为规格正文，相对议题目录。

**spec.modify / spec.delete**

```json
{ "id": "tx-002", "type": "spec.modify", "specId": "spec-export-csv", "payload": "payloads/tx-002.md" }
{ "id": "tx-003", "type": "spec.delete", "specId": "spec-export-excel" }
```

修改为整体替换；删除非叶节点前，必须在同一议题内先处理其子节点。

**spec.move**

```json
{ "id": "tx-004", "type": "spec.move", "specId": "spec-footbrake", "parent": "spec-parking" }
```

只改挂接位置，`target` 随 `parent` 重算；同级顺序按路径排序。

**version.bump**

```json
{ "id": "tx-007", "type": "version.bump", "component": "app", "level": "minor" }
```

`level` 取 `major`、`minor`、`patch`。含 `spec.add`、`spec.modify` 或 `spec.delete` 时不得为 `patch`。

**versiontree.update**

```json
{ "id": "tx-008", "type": "versiontree.update", "component": "app", "dependency": "lib-x", "version": "1.2.0" }
```

**提交时校验**

- `specId` 与现状冲突：add 已存在，其余不存在
- `parent` 不存在，或 `target` 不在 `parent` 之下
- `move` 造成环，或 `specId` 在议题内重复
- `payload` 缺失或为空
- 缺少 `version.bump`，或 `level` 与所含规格事务不匹配
- `dependency` 不在组件树中

### 4.4. vscode命令

| 命令 | 作用 |
|---|---|
| `Baseline QC: 批准关闭` | 对 `closing` 议题执行事务并归档 |
| `Baseline QC: 打回` | 退回 `pending`，重新裁决 |
| `Baseline QC: 开启/关闭 MCP 服务` | 切换 MCP 可用性 |
| `Baseline QC: 查看 Skill 目录` | 在资源管理器中打开 skill 目录，供手动拷贝到 harness |

关闭命令也可在议题详情页触发。
skill 随扩展分发，不自动安装到任何 harness。

---

## 5. 组件和规格设计

v0.0.x 自身即一个组件，不设子组件。

### 5.1. 组件树

```text
bqc
```

### 5.2. 规格树

```text
bqc
├─ ui — 只读界面，不提供内容编辑
│  ├─ ui.component-list — 按版本列出组件及其状态
│  ├─ ui.component-detail — 展示组件版本、子组件、规格与议题
│  ├─ ui.spec-tree — 选定组件后展示其规格树
│  ├─ ui.spec-detail — 展示规格元信息、父子规格与相关议题
│  ├─ ui.issue-detail — 展示议题事务与材料链接
│  └─ ui.issue-review — closing 议题可批准或打回
├─ issue — 议题是裁决的唯一载体
│  ├─ issue.open — 创建议题并返回目录
│  ├─ issue.submit — 提交评审，状态转 pending
│  ├─ issue.close-request — 提交关闭请求，状态转 closing 并冻结事务
│  ├─ issue.decide — 人类批准或打回，批准后执行事务并归档
│  └─ issue.permission — AI 无批准权限
├─ tx — 事务是唯一的变更执行单位
│  ├─ tx.spec — 规格新增、修改、删除、移动
│  ├─ tx.version — 按 SemVer 递增组件版本
│  ├─ tx.dependency — 变更组件引用
│  ├─ tx.batch — 同一议题内事务整体生效
│  └─ tx.validate — 提交时校验目标、父子、环、重复与版本一致性
├─ api — 0 层接口
│  ├─ api.mcp-read — 提供组件、规格、议题的只读查询
│  ├─ api.mcp-issue — 提供议题生命周期操作
│  └─ api.command — 提供批准、打回、MCP 开关、skill 目录命令
├─ skill — 随扩展分发的 harness 技能
│  ├─ skill.basis — 说明 bqc 理念与查询方式
│  ├─ skill.work — 指导 AI 在设计、开发、测试中依规工作
│  └─ skill.distribute — 由扩展提供目录，手动装载
├─ guard — 写入边界
│  ├─ guard.single-writer — 只有插件写入两棵树与归档
│  └─ guard.soft — 无法阻止外部硬改，只能检测与告警
└─ nfr — 非功能
   ├─ nfr.performance — 千条规格内，树视图 200ms 内响应
   ├─ nfr.compat — 事务按 type 分发，新增类型不破坏旧议题
   └─ nfr.local — 全部数据留在工作区，不上传
```

### 5.3. 规格 ID

规格的稳定 ID 与展示路径分离：`id` 一经创建不再变化，`target` 路径只表示当前位置。这样 `spec.move` 不会破坏议题引用。