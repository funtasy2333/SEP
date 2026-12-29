<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
### 4.2 列项 `list`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `listType` | 否 | `dash` | `dash`（破折号，一级）、`alpha`（a）b）…，一级）、`boxed`（方框数字，一级）、`number`（1）2）…，二级）、`dot`（间隔号，二级）。注：`boxed` 不属于 GB/T 1.1—2020 7.5.3 规定的列项形式（DOCX 导出会告警并回退为数字编号），标准起草应优先使用 `dash`/`alpha`（一级）与 `dot`/`number`（二级，其中 `number` 用于 `alpha` 之下，`dot` 可用于 `dash` 或 `alpha` 之下） |
| `level` | 否 | 由 `listType` 决定 | `number`、`dot` 固定为 2 级，其余为 1 级；不要写，写了必须一致 |
| `continueNumbering` | 否 | 重新编号 | 继续前一列项编号：`true` 时首项接续**同一父节点内、前面最近的同类型列项**（`alpha` 接 `alpha`，`number` 接 `number`）的末项序号；省略或 `false` 为重新编号（从 a）、1）起）。只用于 `alpha`、`number` |
| `items` | 是 | | 至少一项；每项可以是字符串、行内数组或 `{ "content": …, "id": … }` |

写作片段暂不支持罗马数字列项（模型已于 WP8.M G7 支持小写罗马 `roman`，写作入口留后续交互任务），也不支持列项嵌套列项：需要二级列项时，在一级列项之后再写一个 `number` 或 `dot` 列项。

按 GB/T 1.1—2020 7.5.1，列项应由引语引出，系统**不会**自动补齐各项末尾标点：以句号结尾的引语引出以句号（`。`）结尾的各项；以冒号结尾的引语引出以分号（`；`）或逗号（`，`）结尾的各项；**最后一项均应以句号（`。`）结束**。

```json ses-example context=chapter
[
  "列项应由引语引出，包含以下内容：",
  { "kind": "list", "items": ["第一项内容；", "第二项内容。"] },
  "按顺序执行的各项应符合下列要求：",
  { "kind": "list", "listType": "alpha", "items": ["甲项要求；", { "content": ["乙项要求，其中", { "text": "x", "marks": [{ "type": "variable" }] }, "应满足下列条件："] }] },
  { "kind": "list", "listType": "number", "items": ["二级列项第一项；", "二级列项第二项。"] }
]
```

**继续编号与重新编号。** 一组列项被段落或二级列项隔开后要接着编号时，在后面的列表上写 `"continueNumbering": true`；新的一组列项不写（重新编号）。不要把 a）、b）、1） 这类序号写进文字。下例中一级字母列项显示为 a）、b），两组二级数字列项都从 1）开始：

```json ses-example context=chapter
[
  { "kind": "paragraph", "content": "开展风险识别时，分析以下内部因素和外部因素。" },
  { "kind": "list", "listType": "alpha", "items": ["内部因素，包括但不限于："] },
  { "kind": "list", "listType": "number", "items": ["组织架构；", "管理制度；", "人员能力。"] },
  { "kind": "list", "listType": "alpha", "continueNumbering": true, "items": ["外部因素，包括但不限于："] },
  { "kind": "list", "listType": "number", "items": ["市场环境；", "监管要求；", "外部相关方情况。"] }
]
```

- 接续目标只在同一父节点（同一章、条、附录、注或单元格）内查找；中间隔着段落、注或其他类型的列项不影响。
- 前面没有同类型列项时无法接续：写入仍会成功，但按重新编号显示，文档校验给出 `list-continue-orphan` 警告（规则 `structure.list-continuation`），应改为重新编号或调整位置。
- 读取节点（`readNode`）时，继续编号的列表带 `"continueNumbering": true`；重新编号的列表不带该字段。修改编号关系就用 `replace` 回传改过该字段的列表。
- `dash`、`dot`、`boxed` 没有序号，写 `continueNumbering: true` 会被拒绝：

```json ses-example context=chapter expect=error code=invalid-value path=fragment[0].continueNumbering
[{ "kind": "list", "listType": "dash", "continueNumbering": true, "items": ["破折号列项没有序号"] }]
```
