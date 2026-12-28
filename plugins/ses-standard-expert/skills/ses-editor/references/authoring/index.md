<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
# 写作参考索引（按需读取）

三条总则：
1. 片段永远是**数组**（单个节点也放在数组里）。
2. **不要手写编号**（章/条/图表/公式/注/附录/参考文献序号均由系统生成）。
3. 插入或替换前先确认目标上下文（`context`），并注意 GB/T 1.1 标点自管清单（`conventions`）。

调用方式：`get_authoring_reference({ topic: "<topic>" })` 或 `{ topics: ["context", "paragraph"] }`（最多 6 项）。仅打开、列文档或只读查询时无需调用。需要完整原文时传 `{ topic: "full" }`。

| topic | 章节 | 何时读取 |
| --- | --- | --- |
| `overview` | 1~2 总则与通用规则 | 片段形态、id、行内标记/公式、块与字符串、严格字段检查 |
| `context` | 3 上下文 | 各父节点/层级允许的 kind 与子条层级规则 |
| `paragraph` | 4.1 段落 | paragraph 写法与字符串简写（行内标记见 overview） |
| `list` | 4.2 列项 | dash/alpha/number/dot、continueNumbering 与引语标点 |
| `table` | 4.3 表 + 9 patch_table | table、表注、表脚注及局部表格补丁 patch_table |
| `figure` | 4.4 图 | figure data URL、图题与导出限制 |
| `formula` | 4.5 公式 | formula LaTeX、whereList 与斜体变量符号 |
| `note` | 4.6 注与示例 | note / example 单段限制与附加信息规则 |
| `clause` | 4.7/4.9/4.10 章条附录 | clause、chapter、appendix 结构与横排附录 |
| `term` | 4.8 术语条目 | termEntry、英文对应词、定义、来源/注/示例 |
| `bibliography` | 4.11 参考文献 | bibEntry 格式与全角空格约定 |
| `issues` | 5 问题代码 | 归一化错误代码表及典型错误示例 |
| `conventions` | 6 GB/T 1.1 写作约定 | 必备章、标点自管清单、条款边界、交叉引用 |
| `replace` | 7 替换与丢失内容 | replaceable、acceptLoss 与保留样式策略 |
| `template` | 8 模板创作 | 占位变量、模板骨架编排与按模板建稿 |
| `patch_table` | 9 局部表格补丁 | tableLayout 坐标、set_cell/insert_row/表注/脚注补丁 |
| `full` | 全文 | 完整写作参考原文（低频，需全量核对时使用） |
