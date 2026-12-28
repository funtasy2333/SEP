<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
### 4.3 表 `table`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `caption` | 是 | | 表题（行内内容，可为空字符串；不要写「表1」） |
| `captionEn` | 否 | 无 | 英文表题 |
| `orientation` | 否 | `portrait` | `portrait` 或 `landscape`（宽表横排） |
| `headerRowCount` | 否 | `1` | 表头行数，0 ~ 行数的整数（按 GB/T 1.1—2020 9.8.4，每个表应有表头，常规表至少取 1） |
| `rows` | 是 | | 至少一行；行可以是单元格数组，或 `{ "cells": […], "id": … }` |
| `notes` | 否 | `[]` | 表注，元素是字符串或 `{ "content": … }` |
| `footnotes` | 否 | 无 | 表脚注定义数组 |

单元格是字符串，或 `{ "content": …, "colspan": 1, "rowspan": 1, "header": … }`：

- `content` 必填（空单元格写 `""`；但按 GB/T 1.1—2020 10.4.2.2，无内容的表数据单元格不应留空，应填写一字线连接号 `"—"`，系统不会把 `""` 自动渲染为 `"—"`）；可放段落和列项；
- `colspan`、`rowspan` 缺省为 1，上限 100；
- `header` 缺省为「所在行号 < `headerRowCount`」。

在 `footnotes` 中定义表脚注，用 `tableFootnoteRef.targetId` 从同一表的单元格引用。每条定义都需要显式、唯一的 `id` 和非空的 `content`，并且至少被引用一次。同一脚注可被多次引用，引用自身的 `id` 可以由系统生成。按 GB/T 1.1—2020 9.12.2，表脚注可包含要求型条款（区别于表注，表注不应包含要求/指示/推荐/允许型条款），完整句子末尾须手写句号。

```json ses-example context=chapter
[
  {
    "kind": "table",
    "caption": "测量结果",
    "rows": [
      [{ "content": [{ "text": "数值", "marks": [{ "type": "tableFootnoteRef", "targetId": "fn1", "id": "ref1" }] }] }]
    ],
    "footnotes": [{ "id": "fn1", "content": "测量条件见5.1。" }]
  }
]
```

读取时引用以独立的空文本原子片段返回，连同稳定的引用和定义 id 可原样回传替换。

各行按 `colspan`/`rowspan` 展开后占用的列数必须一致，`rowspan` 不能越过最后一行，否则 `table-grid`。表格单元格里不能再放表、图等其他块。

```json ses-example context=chapter
[
  {
    "kind": "table",
    "caption": "检验项目",
    "headerRowCount": 2,
    "rows": [
      [{ "content": "项目", "rowspan": 2 }, { "content": "指标", "colspan": 2 }],
      ["下限", "上限"],
      ["长度\nmm", "1", "2"],
      ["质量\nkg", { "content": ["1", "2"] }, { "content": ["指标包括：", { "kind": "list", "items": ["项一；", "项二。"] }] }]
    ],
    "notes": ["本表数值均为标准状态下的指标。"]
  }
]
```

## 9. 局部表格操作（patch_table）

当表格带有列宽、样式、合并单元格、方向或大量未改单元格时，无需整体 `replace`（整体替换默认触发 `replace-loses-content`），可使用 `op: "patch_table"` 直接对表格节点（`stdTable` 的 `nodeId`）按顺序施加一组局部补丁。局部修改会自动保留未改动单元格的内容、`colwidth`、`columns` 名义列宽、单元格/行列样式、`colspan`/`rowspan` 与纸面方向。

- **读取坐标与索引**：用 `readNode` / `get_node` 读取表格时，除 `ir` 外还会返回只读的 `tableLayout`：
  - `rowCount`、`colCount`、`headerRowCount`；
  - `rows[r].cells` 按列给出各格子的 0-based 坐标与合并覆盖关系：主格含 `colspan`、`rowspan`、`header`、`text`；被合并覆盖的格子返回 `{ col, coveredBy: { row, col } }`；
  - `notes` 列出全部表注的 0-based `index`、`id` 与纯文本；
  - `footnotes` 列出全部表脚注的 `footnoteId`、渲染编号 `label`、表内引用次数 `refCount` 与纯文本。
- **支持的 `patches` 动作**：
  - `set_cell`：`{ "action": "set_cell", "row": 0, "col": 1, "content": … }` — 修改主格内容（字符串、行内数组或 `paragraph`/`list` 块数组；禁止指向被合并覆盖的坐标）。
  - `insert_row`：`{ "action": "insert_row", "at": 2 | "end", "cells": [...], "header"?: true }` — 在指定行位置插入整行（`cells` 总列跨度须与表格总列数一致，不得穿过跨行合并区域；表头行须保持在表格顶部连续，新增单元格自动继承对应列的 `colwidth`）。
  - `delete_row`：`{ "action": "delete_row", "row": 2 }` — 删除整行（至少保留 1 行；不得删除涉及 `rowspan > 1` 或被上方合并覆盖的行）。
  - `add_note` / `update_note` / `delete_note`：按 0-based `index`（及 `add_note` 可选 `at`）增、改、删表注（支持纯文本或含行内公式的行内数组；删空表注行时自动清理容器；兼容旧 `tableFootnote` 节点）。
  - `add_footnote` / `update_footnote` / `delete_footnote`：新增（可省略 `id` 自动生成，或在同批后面的 `set_cell`/`insert_row` 中通过 `{ "type": "tableFootnoteRef", "targetId": "..." }` 引用）、修改或删除表脚注。若表脚注仍被引用，`delete_footnote` 默认报 `footnote-in-use`，传 `"removeRefs": true` 可连同表内引用上标一并清理。执行末尾会自动按表内首次出现顺序重排表脚注条目。
  - `set_caption`：`{ "action": "set_caption", "caption"?: …, "captionEn"?: … }` — 更新中/英文表题（`captionEn` 传 `null` 或空串可清除英文表题）。
  - `set_unit`：`{ "action": "set_unit", "unit": "单位为毫米" | null }` — 设置或清除表格单位（`null` 清除）。按 GB/T 1.1—2020 9.8.4，表中所有量单位相同时须写完整中文陈述（如 `"单位为毫米"`、`"单位为毫克每升"`），系统原样保存、不会自动补「单位为」。另需注意 `table.unit` 目前仅在 XML46687 导出输出，DOCX/HTML 尚未放行；需要导出 DOCX/HTML 时应将单位写在表头列中，不要调用 `set_unit`。

局部表格操作示例（这是操作而不是写作片段，不带 `ses-example` 标记）：

```json
{
  "op": "patch_table",
  "nodeId": "tbl-perf",
  "patches": [
    { "action": "add_footnote", "id": "fn-temp", "content": "温度允许偏差为 ±2 ℃。" },
    {
      "action": "set_cell",
      "row": 1,
      "col": 2,
      "content": [{ "text": "25.0", "marks": [{ "type": "tableFootnoteRef", "targetId": "fn-temp" }] }]
    },
    { "action": "add_note", "content": "注文本支持行内公式或常规文本。" },
    { "action": "set_unit", "unit": "单位为毫克每升" }
  ]
}
```
