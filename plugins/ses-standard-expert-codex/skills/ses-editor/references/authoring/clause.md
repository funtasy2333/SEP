<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
### 4.7 条 `clause`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `title` | 否 | 空 | 条标题（不要写条号） |
| `titled` | 否 | 标题非空 | `false` 表示无题条（此时不能给 `title`）；`true` 时必须有非空标题 |
| `level` | 否 | 由位置推导 | 见第 3 节 |
| `children` | 否 | `[]` | 子节点：块、子条、术语条目（取决于层级） |

按 GB/T 1.1—2020 7.3.1、7.3.3 与 7.3.4：同一层次有 2 个及以上并列条时才可设条（不设孤立子条）；同一章或条的下一层次中，各条有无标题应一致，不得混排；无题条不应再分条。

同级有题条示例：

```json ses-example context=chapter
[
  { "kind": "clause", "title": "通用要求", "children": ["应符合……的规定。"] },
  { "kind": "clause", "title": "性能要求", "children": ["性能指标应符合表1的规定。"] }
]
```

同级无题条示例：

```json ses-example context=chapter
[
  { "kind": "clause", "children": ["无题条首条条文，只有条号。"] },
  { "kind": "clause", "children": ["无题条次条条文，同级各条均无标题。"] }
]
```

### 4.9 章 `chapter`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `title` | 是 | | 章标题，不能为空（不要写章号） |
| `secType` | 否 | 按标题推断 | `scope`、`norm-refs`、`terms`、`general`。标题恰为「范围」→ `scope`，「规范性引用文件」→ `norm-refs`，「术语和定义」→ `terms`，其余 `general` |
| `children` | 否 | `[]` | 块、1 级条、术语条目 |

按 GB/T 1.1—2020 6.2.2 表 3 与 8.5～8.7，第 1 章「范围」、第 2 章「规范性引用文件」、第 3 章「术语和定义」为必备章标题；无引用文件或无需界定术语时仍须保留章标题并写固定说明语（「本文件没有规范性引用文件。」/「本文件没有需要界定的术语和定义。」）。

```json ses-example context=body
[
  { "kind": "chapter", "title": "范围", "children": ["本文件规定了……的要求和试验方法。", "本文件适用于……。"] },
  {
    "kind": "chapter",
    "title": "技术要求",
    "children": [
      { "kind": "clause", "title": "通用要求", "children": ["应符合……的规定。"] },
      { "kind": "clause", "title": "具体指标", "children": ["各项指标应符合……的规定。"] }
    ]
  }
]
```

### 4.10 附录 `appendix`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `title` | 是 | | 附录标题，不能为空（不要写「附录A」，也不要写「（规范性）」） |
| `normative` | 否 | `false` | `true` 为规范性附录，`false` 为资料性附录 |
| `orientation` | 否 | 纵向（读出时不含此字段） | `portrait` 或 `landscape`。`landscape` 时整个附录（编号、性质、标题、引导文字和图表）从横页起排，跨页保持横向；附录内的表、图不必再单独设为横排。只影响 HTML/PDF 与 DOCX；XML 无法表达附录方向，横向附录导出 XML 时会被拒绝 |
| `children` | 否 | `[]` | 块、1 级条、术语条目 |

```json ses-example context=appendices
[
  { "kind": "appendix", "title": "试验方法", "normative": true, "children": ["……"] }
]
```

宽表所在的附录整体横排，避免附录标题和一两行引导文字单独占一张竖页：

```json ses-example context=appendices
[
  {
    "kind": "appendix",
    "title": "方法验证汇总",
    "orientation": "landscape",
    "children": [
      {
        "kind": "paragraph",
        "content": [
          "方法参数及验证结果见",
          { "text": "表A.1", "marks": [{ "type": "crossRef", "targetId": "tbl-validation", "targetKind": "table" }] },
          "。"
        ]
      },
      {
        "kind": "table",
        "id": "tbl-validation",
        "caption": "方法参数及验证结果",
        "rows": [["化合物", "定量限\nμg/L", "回收率\n%"], ["PFOA", "0.5", "95"]]
      }
    ]
  }
]
```

向已有附录内部追加内容时用 `appendix` 上下文：

```json ses-example context=appendix
[
  { "kind": "clause", "title": "试验步骤", "children": ["按下列步骤进行。", { "kind": "list", "listType": "alpha", "items": ["取样。", "测量。"] }] }
]
```
