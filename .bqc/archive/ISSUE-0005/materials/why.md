# 为什么补这个

事务寻址改成 tree.路径.字段.动作 之后，地址只存在于文档与议题里。
AI 通过 MCP 只能拿到版本号字符串与规格 path，无法推导 bqc.version/0.0.9 这类成员地址，
也就无法可靠地构造事务——只能靠约定或被口头告知。

## 修复

- component_list / component_get 返回 address。
- 版本与引用同时返回 address 与状态。
- 新增 tx_catalog 工具，直接给出两棵树的字段与动作。