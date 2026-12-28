<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
### 4.11 参考文献条目 `bibEntry`

在 `bibliography` 上下文中，字符串就是一个文献条目；也可以写对象。文献序号由系统编为 [1]、[2]……；正文引用用 `bibRef` 标记指向条目的显式 id。

按 GB/T 1.1—2020 8.13 与 10.3.6：条目末尾**不加标点符号**；文件编号（或「（所有部分）」）与文件名称之间、中文名称各元素之间应空一个汉字的间隙（全角空格 `　`，系统仅在序号后自动加全角空格，不会转换 `content` 内部的半角空格）；国际文件或国外文件须同时给出编号与原文完整名称，不必附中文译名。

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `content` | 是 | | 行内内容，不能为空 |

```json ses-example context=bibliography
[
  "GB/T 1.1—2020　标准化工作导则　第1部分：标准化文件的结构和起草规则",
  { "kind": "bibEntry", "id": "bib-iso", "content": "ISO/IEC Directives, Part 2　Principles and rules for the structure and drafting of ISO and IEC documents" }
]
```
