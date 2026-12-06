# 地址机制重构

## 问题

上一版把 tree.路径.字段.动作 只写在文档和事务里，MCP 无法给出地址，AI 只能猜。
同时点号与斜杠两种写法没有统一解析规则，版本号自带点，按点切分会出错。

## 方案

- 地址解析统一入口 parseAddress：先剥离 spec./component. 前缀；
  version 与 dependency 之后的成员 id 按字面量读取；其余按点或斜杠切分。
- 规格与组件名称禁止点与斜杠，只允许字母、数字、下划线与减号。
- node_get 返回两种写法（address 与 alias），面板同样展示两种。
- tx_catalog 与 component 输出补地址，AI 不再靠约定。