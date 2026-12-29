<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
## 5. 问题与代码

归一化失败时返回问题列表，每项含 `path`（问题位置，如 `fragment[0].children[1].title`）、`code`、`reason`（中文原因）。一次会报出全部问题。

| code | 含义 |
|---|---|
| `invalid-context` | 上下文本身无效 |
| `empty-fragment` | 片段为空（删除内容请用删除操作） |
| `invalid-type` | JSON 类型不对 |
| `missing-field` | 缺少必填字段 |
| `unknown-field` | 未知字段（多为拼写错误） |
| `unsupported-field` | IR 里有、但写作片段暂不支持的字段或标记 |
| `unknown-kind` | 未知的 `kind` |
| `unsupported-kind` | 暂不支持的块（`warning`、`quote`、`code`、`defList`） |
| `not-allowed-here` | 该节点不能放在此上下文或容器中 |
| `invalid-value` | 取值非法（枚举、格式、范围） |
| `empty-value` | 必须非空的内容为空 |
| `invalid-id` | `id` 不是非空字符串、违反派生规则，或是保留的容器名 |
| `duplicate-id` | 片段内 id 重复 |
| `id-conflict` | 与文档里已有的 id 冲突 |
| `level-mismatch` | 显式层级与位置推导的层级不一致 |
| `inline-projection` | 行内标记组合无法在编辑器中保留 |
| `table-grid` | 表格各行占用的列数不一致，或 `rowspan` 越界 |

典型错误示例（`expect=error` 的示例必须产生指定 `code` 与 `path` 的问题）：

```json ses-example context=chapter expect=error code=level-mismatch path=fragment[0].level
[{ "kind": "clause", "level": 2, "title": "章下面的第一级条应为 1 级" }]
```

```json ses-example context=foreword expect=error code=not-allowed-here path=fragment[0].kind
[{ "kind": "chapter", "title": "前言里不能放章" }]
```

```json ses-example context=chapter expect=error code=unknown-field path=fragment[0].contnet
[{ "kind": "paragraph", "contnet": "字段名拼错" }]
```

```json ses-example context=chapter expect=error code=table-grid path=fragment[0].rows[1]
[{ "kind": "table", "caption": "列数不一致", "rows": [["甲", "乙"], ["丙"]] }]
```

```json ses-example context=chapter expect=error code=duplicate-id path=fragment[1].id
[
  { "kind": "paragraph", "id": "p-1", "content": "甲" },
  { "kind": "paragraph", "id": "p-1", "content": "乙" }
]
```

```json ses-example context=chapter expect=error code=unsupported-kind path=fragment[0].kind
[{ "kind": "quote", "content": ["暂不支持引文块"] }]
```

```json ses-example context=chapter expect=error code=inline-projection path=fragment[0].content[0].marks[1]
[{ "kind": "paragraph", "content": [{ "text": "重复标记", "marks": [{ "type": "bold" }, { "type": "bold" }] }] }]
```
