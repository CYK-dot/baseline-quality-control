# Baseline QC

> 让 AI 改代码，但不悄悄改承诺。

> 简洁不是风格偏好，是正确性的一部分：复杂度会一直增长，直到超过人或 AI 的注意力上限，交付物对问题的暴露面随之变大。

用规格树与议题裁决管理软件承诺的 VS Code 扩展。规格是项目落地的最终验收点；任何对规格的改动都必须走议题，由人批准后才落地。

## 解决什么

- AI 修 A 时把已有的 B 改坏。
- AI 擅自改变行为、做出架构决策，直到使用时才暴露。

BQC 把「承诺」变成可验证、可裁决的数据：规格树记录承诺，议题承载争议，事务负责执行，版本记录结果。

## 核心概念

| 概念 | 含义 |
|---|---|
| 规格 | 一条可验证的承诺，分功能规格与非功能规格 |
| 规格树 | 按层次组织的规格，每个节点都承载承诺 |
| 版本 | SemVer；规格不变递增 patch，规格变更递增 minor，规格大改递增 major |
| 组件树 | 记录项目引用了哪些子项目及其版本 |
| 议题 | 一次规格争议，含议题材料与若干裁决事务 |
| 裁决事务 | 可执行的 JSON 操作：增删改移规格、递增版本、变更引用 |

## 工作流

```text
AI 发起议题 → 补充材料与事务 → 提交评审
   → 人与 AI 裁决 → 按结论修改事务 → 提交关闭请求
   → 人在 VS Code 检视 → 批准执行事务并归档 / 打回重新裁决
```

AI 只能发起议题、提交评审、提交关闭请求；**批准与打回只能由人在 VS Code 中执行**。

## 使用

扩展在本机 `127.0.0.1:8721` 提供 MCP 服务（streamable-http，路径 `/mcp`），harness 通过它读取规格、创建与推进议题。端口在设置 `bqc.mcp.port` 中修改，命令面板可开关服务。

技能文档随扩展分发，用 **Baseline QC: 查看 Skill 目录** 打开后手动装载到 harness。

### 一键适配 DSH

命令面板提供两条：

- **Baseline QC: 安装到 DSH**：把四个技能写入 `~/.dsh/skills`，并在 DSH profile 的 `cordis.patch.yml` 追加 MCP 客户端条目（自动备份配置）。
- **Baseline QC: 从 DSH 卸载**：删除已安装技能并移除该条目，其余配置不动。

安装记录写在 `~/.dsh/.bqc-install.json`，卸载只清理记录内的内容。DSH 侧改动需重启后生效。

数据全部保存在工作区 `.bqc/` 下，以 JSON 与 Markdown 承载，可 diff、可提交、可人工修复。

## 开发

```powershell
npm install
npm test                                  # 核心引擎与 MCP 测试
npm run build                             # 打包到 dist/
npx @vscode/vsce package --no-dependencies --allow-missing-repository
code --install-extension .\baseline-qc-0.0.1.vsix --force
```

## 文档

- 产品定义：`docs/PRODUCT.md`
- v0.1.x 需求（测试用例绑定）：`docs/requirements/0.1.x-case-binding.md`

## 许可证

GPL-3.0-only，见 `LICENSE`。打包产物内含第三方组件，其许可见 `THIRD_PARTY_NOTICES.md`。
