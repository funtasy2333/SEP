# 写作片段说明（AI 写作参考）

本文是 WP9.3 MCP 工具 `get_authoring_reference` 的**唯一来源**，面向通过 MCP 向 SES 文档写入内容的 AI。

> 维护约定：文中标记为 `ses-example` 的 JSON 代码块是**可执行的示例**——测试会逐条读取、归一化、投影为编辑器节点并用生产 schema 校验（`packages/shared/src/ir/__tests__/authoringReference.test.ts`、`packages/client/src/extensions/authoringFragments.test.ts`）。第 3 节的上下文表、第 5 节的问题代码也由测试与实现核对。修改实现（`packages/shared/src/ir/authoring.ts`、`fragmentContext.ts`）或本文时必须同步另一方，否则测试失败。
>
> 示例代码块的信息串格式：`json ses-example context=<父节点> [expect=error code=<问题代码> path=<问题路径>]`。`context=clause:2` 表示父条为 2 级。

## 1. 什么是写作片段

向文档**插入或替换**内容时，你提交一个**片段**：一个节点数组，加上插入位置（上下文，见第 3 节）。片段是精简版的 IR（`packages/shared/src/ir/types.ts`）：

- `id` 和所有可以推导的字段都可以省略；
- 行内内容可以直接写字符串；
- 数组里的字符串就是段落（在参考文献里是文献条目）。

服务端把片段归一化为完整 IR，再投影为编辑器节点写入文档。**全有或全无**：只要有一个问题，整批都不会写入，并返回带路径的问题列表（第 5 节）。

三条总则：

1. 片段永远是**数组**，即使只有一个节点。
2. **不要手写编号**：章号、条号、图号、表号、公式号、注号、附录字母、参考文献序号全部由系统计算。标题里只写标题文字（章标题写「范围」，不要写「1 范围」；表题写「限值」，不要写「表1 限值」）。
3. 先看第 3 节确定上下文：同一种节点放在不同位置，允许与否、层级都不同。

## 2. 通用规则

### 2.1 id

- `id` 可省略，省略时自动生成。给出时必须是非空字符串，片段内不得重复，也不得与文档里已有的 id 冲突。
- `id` 不能是这五个容器名：`foreword`、`introduction`、`body`、`appendices`、`bibliography`。操作里的 `parent` 先按容器名解析，用容器名作 id 的章、条、附录将永远无法作为插入、移动的目标；这样的 id 会被拒绝，问题代码为 `invalid-id`。
- **要被交叉引用的节点，创建时就要写显式 `id`**，引用方才有目标可指（见 2.2 的 `crossRef`）。
- 表行、单元格、列项项、式中项的 id 同样可省略。
- 注、示例、列项项里的段落 id 由所属节点派生为 `<所属 id>.p0`，不要单独指定（写了也必须等于这个值）。
- 修改既有节点时沿用它原来的 id；新增节点省略 id 即可。

### 2.2 行内内容

凡是「行内内容」字段（`content`、`title`、`caption`、`term` 等）都可以写成：

- 字符串：`"本文件适用于……"`；
- 数组：元素是字符串，或 `{ "text": "……", "marks": [ …标记… ] }` 对象。需要加粗、上标、引用时用对象。

文本里的换行写成 `\n`（在片段里会成为独立的换行）。空字符串会被丢弃。**空文本仅可带表脚注引用标记**。相邻且标记完全相同的文字会合并成一个片段（编辑器里它们本来就是同一段文字）。

标记（`marks`）按 IR 原样接受：

| type | 其他字段 | 说明 |
|---|---|---|
| `bold` `italic` `underline` `sub` `sup` `strike` `code` | 无 | 同一段文字上同一种标记只能出现一次；`code` 不能与其他标记组合 |
| `variable` | `kind`、`name`（可选字符串） | 标记变量符号（语义标记） |
| `externalLink` | `href`（必填）、`title`、`target`、`rel` | `href` 只接受 `http://`、`https://`、`mailto:`、`tel:` 开头且不含空白的地址 |
| `crossRef` | `targetId`（必填）、`targetKind`（可选） | 引用章、条、附录、图、表、公式、注、示例等；`targetKind` 取 `chapter` `clause` `appendix` `figure` `table` `formula` `note` `example` `bibliography` `term` `index` `paragraph` `listItem`（被引用的有序列项） `abbreviation`（缩略语表中的项） |
| `bibRef` | `targetId`（必填） | 引用参考文献条目 |
| `termRef` | `targetId`（必填） | 引用术语条目 |
| `tableFootnoteRef` | `targetId`（必填）、`id`（可选） | 表单元格中引用同一表的脚注 |

交叉引用的显示文字由系统按编号生成（如「表1」「5.2」），你写的 `text` 会在导出时被替换，建议写成与编号一致的文字便于阅读。`targetId` 必须是目标节点的显式 id；目标不存在时这里**不会**报错，由后续的文档校验报告悬空引用。建议总是同时写 `targetKind`：写了之后，目标的类型与之不符也会在文档校验中报告。`crossRef` 的文字里不能含换行。

行内公式写成 `{ "formula": { "latex": "…" } }`（可选 `id`），与主公式同一引擎排版（DOCX 为 Word 公式，PDF 为 KaTeX）。可用于正文类位置：段落、列项、注、示例、表格单元格、术语定义、式中符号与释义；**不能**用于章/条/附录标题、图题、表题、术语名与英文名、术语来源、参考文献（会被拒绝）。公式片段不能同时带 `text` 或 `marks`；`latex` 不能为空，且必须能被 KaTeX 解析，否则写入时报 `invalid-value`。读出节点时，公式片段为 `{ "text": "", "formula": { "id": …, "latex": … } }`，可原样回传。分式、求和等较高的公式放在行内会撑高所在行，建议写成独立公式。

```json ses-example context=chapter
[
  { "kind": "paragraph", "content": ["当体积流量 ", { "formula": { "latex": "q_{V}" } }, " 大于设计值时，应复核管道截面积。"] }
]
```

暂不支持：行内样式 `style`、脚注 `footnote`、行内图 `image`（模型已于 WP8.M G3 支持，写作入口留后续交互任务）。

DOCX、HTML、PDF 支持 `bold`、`italic`、`underline`、`sub`、`sup`、`crossRef`，以及同一表中有效的结构化表脚注引用 `tableFootnoteRef`。`strike`、`code`、`variable`、`externalLink`、`bibRef`、`termRef` 可写入、保存并通过 JSON 导出。需要 DOCX、HTML 或 PDF 时，先查看 `validate_document` 的 `exports`，并把这些标记改为可导出的形式。参考文献和术语引用可写成普通文字。

```json ses-example context=chapter
[
  {
    "kind": "paragraph",
    "content": [
      "排放限值应符合",
      { "text": "表1", "marks": [{ "type": "crossRef", "targetId": "tbl-limit", "targetKind": "table" }] },
      "的规定，其中",
      { "text": "关键指标", "marks": [{ "type": "bold" }] },
      "CO",
      { "text": "2", "marks": [{ "type": "sub" }] },
      "的限值最严。"
    ]
  },
  {
    "kind": "table",
    "id": "tbl-limit",
    "caption": "排放限值",
    "rows": [
      ["污染物", "限值\nmg/m³"],
      [{ "content": [{ "text": "CO" }, { "text": "2", "marks": [{ "type": "sub" }] }] }, "10"]
    ]
  }
]
```

其余标记的写法（可与上例一起参考）：

```json ses-example context=chapter
[
  {
    "kind": "paragraph",
    "content": [
      { "text": "斜体", "marks": [{ "type": "italic" }] },
      { "text": "下划线", "marks": [{ "type": "underline" }] },
      { "text": "删除线", "marks": [{ "type": "strike" }] },
      { "text": "上标", "marks": [{ "type": "sup" }] },
      { "text": "代码", "marks": [{ "type": "code" }] },
      { "text": "m", "marks": [{ "type": "variable", "name": "m" }] },
      { "text": "GB/T 1.1", "marks": [{ "type": "bibRef", "targetId": "bib-gbt1" }] },
      { "text": "标准化", "marks": [{ "type": "termRef", "targetId": "term-std" }] },
      { "text": "标准化管理委员会", "marks": [{ "type": "externalLink", "href": "https://www.sac.gov.cn/", "title": "官网" }] }
    ]
  }
]
```

### 2.3 块与字符串

- 在可以放块的位置，数组里的**字符串就是一个段落**；对象写 `{ "kind": "paragraph", "content": … }`。
- 表格单元格、术语定义的内容：字符串 = 一个段落；块数组 = 多个块（字符串 = 段落，对象需带 `kind`）；若数组元素全是行内片段对象（`{ "text": … }`），则整体是**一个**段落。块数组与行内片段不能混写。
- 注、示例、列项项只有**一段**内容，直接写行内内容；不能写多个段落，也不能嵌套其他块。

### 2.4 字段检查是严格的

- 未知字段会被拒绝（防止 `contnet` 这样的拼写错误被静默忽略）。
- IR 里存在但写作片段暂不支持的字段（如图的 `imageWidth`、图例 `legend`、图中示例 `examples`、表的 `width`、公式的 `mathml`）会给出专门的提示：请省略。
- `warning`、`quote`、`code`、`defList`（缩略语表）等 IR 扩展块暂不支持，会以 `unsupported-kind` 拒绝。
- 缺省值由系统补齐。可推导字段可以省略：条的 `level` 与列项的 `level` 若给出必须与推导结果一致；`titled` 若给出不能与标题是否为空矛盾；`secType` 若给出则采用你给的值。

读取节点得到的 IR，只要不含暂不支持的字段，就可以原样作为片段回传（替换内容时），其中的 id 会被保留。含暂不支持字段（如手工调整过的列宽、行内样式）的节点，回传时这些字段必须去掉，对应的版式信息会随替换丢失。因此 `replace` 遇到这样的节点默认拒绝，需要显式 `acceptLoss`，见第 7 节。

## 3. 上下文：片段插入在哪里

提交片段时同时给出上下文，格式 `{ "parent": "<父节点>" }`；父节点是条时必须给出它自己的层级：`{ "parent": "clause", "level": 2 }`（在 2 级条内插入，新条为 3 级）。

| parent | 含义 | 允许的 kind | 子条与子术语条目的层级 |
|---|---|---|---|
| `foreword` | 前言正文 | `paragraph` `list` `table` `figure` `formula` `note` `example` | — |
| `introduction` | 引言正文 | `paragraph` `list` `table` `figure` `formula` `note` `example` | — |
| `body` | 文档顶层的章序列 | `chapter` | — |
| `chapter` | 章内部 | `clause` `paragraph` `list` `table` `figure` `formula` `note` `example` `termEntry` | 1 |
| `clause`，level 1~4 | 1~4 级条内部 | `clause` `paragraph` `list` `table` `figure` `formula` `note` `example` `termEntry` | level+1 |
| `clause`，level 5 | 5 级条内部 | `paragraph` `list` `table` `figure` `formula` `note` `example` | — |
| `appendices` | 文档顶层的附录序列 | `appendix` | — |
| `appendix` | 附录内部 | `clause` `paragraph` `list` `table` `figure` `formula` `note` `example` `termEntry` | 1 |
| `bibliography` | 参考文献列表 | `bibEntry` | — |

要点：

- **条的层级由位置决定**：章或附录的直接子条是 1 级，条的子条比父条大 1 级，最高 5 级。你不用写 `level`；写了就必须与推导值一致，否则 `level-mismatch`。术语条目（`termEntry`）的 `level` 缺省取同一推导值，但只影响显示层级、不影响编号，显式给出 1~5 的整数时原样保留。
- 章只能放在 `body`，附录只能放在 `appendices`；章内不能再放章。
- 前言、引言（区分系统限制与 GB/T 1.1）：系统层面在这两处都只放块（暂不支持在引言内创建条；按 GB/T 1.1—2020 8.4，标准本身允许引言分条编为 `0.1`、`0.2`……）。但按 GB/T 1.1—2020 8.3 与表 3，**前言不应包含要求/指示/推荐/允许型条款，也不应使用图（`figure`）、表（`table`）或数学公式（`formula`）**，且不分条；提出、归口、起草单位等信息应直接写成普通段落，不要用 `note`。
- 附录：系统层面允许放入 `termEntry`，但按 GB/T 1.1—2020 9.6.3.2，**附录中不准许设置“范围”“规范性引用文件”“术语和定义”等内容**，不要在附录中放入术语条目。
- 章与附录的先后顺序（章在前、附录在后）取决于插入位置，不由片段内容保证。
- 一个容器里既有子条又直接放正文段（悬置段）不符合 GB/T 1.1，文档校验会给出警告；有子条时，正文段应放进条里。

```json ses-example context=foreword
[
  "本文件按照GB/T 1.1—2020《标准化工作导则　第1部分：标准化文件的结构和起草规则》的规定起草。",
  "本文件由×××提出。",
  "本文件由全国×××标准化技术委员会（SAC/TC XXX）归口。"
]
```

```json ses-example context=introduction
["随着……，需要对……作出规定。"]
```

```json ses-example context=clause:1
[
  {
    "kind": "clause",
    "title": "二级条甲",
    "children": [
      { "kind": "clause", "title": "三级条甲", "children": ["三级条甲里的正文。"] },
      { "kind": "clause", "title": "三级条乙", "children": ["三级条乙里的正文。"] }
    ]
  },
  {
    "kind": "clause",
    "title": "二级条乙",
    "children": ["二级条乙里的正文。"]
  }
]
```

## 4. 节点

下表中「缺省」一栏是省略时系统补齐的值。对象写法必须带 `kind`（值就是各小节标题里的名称），所有节点都有可选的 `id`，下面的表不再重复这两项。

### 4.1 段落 `paragraph`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `content` | 是 | | 行内内容 |

可放块的位置，字符串就是段落，下面两种写法等价：

```json ses-example context=chapter
[
  "这是一个段落。",
  { "kind": "paragraph", "content": "这是一个段落。" }
]
```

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

### 4.4 图 `figure`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `caption` | 是 | | 图题（可为空字符串；不要写「图1」） |
| `captionEn` | 否 | 无 | 英文图题 |
| `orientation` | 否 | `portrait` | `portrait` 或 `landscape` |
| `src` | 是 | | 只接受 PNG、JPEG、GIF 的 base64 data URL（`data:image/png;base64,……`）；**不会下载外链图片** |
| `alt` | 否 | `""` | 替代文字。DOCX、HTML、PDF 目前不能输出，非空时这三种导出会被拒绝；需要出件时省略 |
| `notes` | 否 | `[]` | 必须为空或省略（模型已于 WP8.M G3 支持图中注，写作入口留后续交互任务；图题只写图的名称，不要将说明写入图题；写作入口支持图中注之前，可暂时在图后使用条文注 `note`，需注意其位于图题下方，与 GB/T 1.1—2020 9.11.1 规定的图中注位置（图题之上）不同） |

```json ses-example context=chapter
[
  {
    "kind": "figure",
    "caption": "示意图",
    "src": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
  }
]
```

### 4.5 公式 `formula`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `latex` | 是 | | LaTeX 源码，首尾空白会被去掉，不能为空（按 GB/T 1.1—2020 9.9.3.1，数学公式本身末尾不加标点） |
| `numbered` | 否 | `true` | 是否编号（按 GB/T 1.1—2020 9.9.2，仅需引用或提示的数学公式才编号；无需引用的公式应显式设为 `false`） |
| `whereList` | 否 | `[]` | 「式中：」说明，元素 `{ "term": 符号, "definition": 说明 }`，两者都必须非空。系统自动渲染「式中：」和「——」，但**不会**自动补齐 `definition` 末尾标点；按 GB/T 1.1—2020 9.9.3.1，前各项须以中文分号「；」结尾，最后一项以中文句号「。」结尾 |

按 GB/T 1.1—2020 9.9.3.1 与 10.4.3：公式中所有变量符号（除非已在“符号和缩略语”章列出）均须按先左后右、先上后下顺序逐一解释，不遗漏也不多写公式中未出现的符号；量关系式直接释义不附单位，数值关系式应说明「……的数值，单位为……」。

按 GB/T 1.1—2020 10.4.6，表示变量的符号应使用斜体。`term` 若写纯文本字符串，DOCX 导出会输出正体，因此**变量符号（含单字母与带上下标符号）均建议写成行内公式**（写法见 2.2），避免与公式中的字形不一致：

```json ses-example context=chapter
[
  {
    "kind": "formula",
    "latex": "E = mc^2",
    "whereList": [
      { "term": [{ "formula": { "latex": "E" } }], "definition": "能量；" },
      { "term": [{ "formula": { "latex": "m" } }], "definition": "质量；" },
      { "term": [{ "formula": { "latex": "c" } }], "definition": "真空中的光速。" }
    ]
  }
]
```

带上下标的量关系式与数值关系式示例（数值关系式需说明「……的数值，单位为……」）：

```json ses-example context=chapter
[
  {
    "kind": "formula",
    "latex": "q_{m} = \\rho_{\\mathrm{w}} q_{V}",
    "whereList": [
      { "term": [{ "formula": { "latex": "q_{m}" } }], "definition": "质量流量；" },
      { "term": [{ "formula": { "latex": "\\rho_{\\mathrm{w}}" } }], "definition": "水的密度；" },
      { "term": [{ "formula": { "latex": "q_{V}" } }], "definition": "体积流量。" }
    ]
  },
  {
    "kind": "formula",
    "numbered": false,
    "latex": "v = 3.6 \\times \\frac{l}{t}",
    "whereList": [
      { "term": [{ "formula": { "latex": "v" } }], "definition": "匀速运动质点的速度的数值，单位为千米每小时（km/h）；" },
      { "term": [{ "formula": { "latex": "l" } }], "definition": "运行距离的数值，单位为米（m）；" },
      { "term": [{ "formula": { "latex": "t" } }], "definition": "时间间隔的数值，单位为秒（s）。" }
    ]
  }
]
```

### 4.6 注 `note` 与示例 `example`

内容只有一段，同一作用域内单条注不编号、多条自动编为「注1」「注2」，示例同理——不要自己写「注：」「示例：」前缀。按 GB/T 1.1—2020 9.2，注和示例属于附加信息，宜表述为对事实的陈述，**不应包含要求、指示、推荐或允许型条款**（不使用「应」「不应」「宜」「不宜」等能愿动词）；句末标点由作者自行书写。

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `content` | 是 | | 行内内容，或恰含一个 `paragraph` 的块数组 |

```json ses-example context=chapter
[
  { "kind": "note", "content": "单条注不带编号。" },
  { "kind": "example", "content": "示例的内容。" }
]
```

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

### 4.8 术语条目 `termEntry`

| 字段 | 必填 | 缺省 | 说明 |
|---|---|---|---|
| `term` | 是 | | 术语，不能为空 |
| `termEn` | 否 | 无 | 英文对应词（按 GB/T 1.1—2020 8.7.3.1，每个术语条目应给出英文对应词；按 10.3.5，除原文需大写外均小写） |
| `definition` | 是 | | 定义，不能为空；字符串、段落字符串数组或块数组（只允许段落） |
| `source` | 否 | 无 | 来源，如 `"GB/T 1.1—2020，3.1"`；**不要**把「[来源：……]」写进 `definition` |
| `notes` | 否 | `[]` | 术语的注 |
| `examples` | 否 | `[]` | 术语的示例 |
| `level` | 否 | 与位置对齐 | 显示层级，1~5 的整数，缺省见第 3 节；不影响编号 |

不支持嵌套术语条目和 TBX 语言集。术语条目应放在「术语和定义」章（或其下的条）中。按 GB/T 1.1—2020 8.7.3.3，定义使用陈述型条款、不含要求型条款且末尾加句号。按 8.7.3.1 与 9.11.1，要素排列顺序为定义 → 示例 → 注 → 来源（DOCX 按此顺序输出；HTML/PDF 因历史版式固定，来源排在注、示例之前）。

```json ses-example context=chapter
[
  "下列术语和定义适用于本文件。",
  {
    "kind": "termEntry",
    "term": "标准化",
    "termEn": "standardization",
    "definition": "为了在既定范围内获得最佳秩序，……的活动。",
    "source": "GB/T 20000.1—2014，2.1.1",
    "notes": ["该活动主要包括……"],
    "examples": ["示例内容。"]
  }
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

## 6. 写作约定（GB/T 1.1 要点）

- **必备章与固定引导语（6.2.2 表 3、8.5～8.7）**：第 1 章「范围」、第 2 章「规范性引用文件」、第 3 章「术语和定义」为必备章；第 2、3 章无内容时仍须保留章标题并写固定引导语（「本文件没有规范性引用文件。」/「本文件没有需要界定的术语和定义。」）。章、条、附录的标题只写文字；编号、「附录A」「（规范性）」字样、图表公式的编号都由系统生成。
- **前言与附录禁止项（8.3、9.5.2、9.6.3.2）**：前言不应包含要求/指示/推荐/允许型条款，也不应使用图、表或数学公式，且不分条；提出/归口/起草单位直接写成普通段落，不放在 `note` 中；称呼文件自身只用「本文件」，不要在后面加书名号和文件名称。附录中不准许设置「范围」「规范性引用文件」「术语和定义」等内容，不要在附录中放入 `termEntry`。
- **条的分层、悬置段与标题一致性（7.3.1、7.3.3、7.3.4、7.4）**：同一层次有 2 个及以上并列条时才可设条（不设孤立子条），分层不跳级；同级条有无标题应一致，不得混排；无题条不应再分条；有子条的容器不要同时直接放正文段（悬置段）。
- **列项引语与层级搭配（7.5.1、7.5.3）**：列项须有引语，同一层级用同一种列项类型；一级用 `dash` 或 `alpha`，二级仅用 `dot`（可用于 `dash` 或 `alpha` 之下）或 `number`（用于 `alpha` 之下），不用非标的 `boxed`。被隔开的同一组有序列项用 `continueNumbering: true` 接着编号（见 4.2），不要手写序号。
- **末尾标点自管清单**：系统**不会**自动补齐以下位置的末尾标点，须由作者手写：
  - `formula.whereList` 的 `definition`：前各项以中文分号「；」结尾，最后一项以中文句号「。」结尾（9.9.3.1）；
  - `list.items`：句号引语引出「。」结尾的各项，冒号引语引出「；」或「，」结尾的各项，最后一项均以「。」结尾（7.5.1）；
  - 普通段落、注（`note`）、示例（`example`）、术语定义（`termEntry.definition`）及表脚注（`table.footnotes`）的完整句子末尾标点。
  - **以下位置末尾不加标点**：章/条/附录/图/表标题、数学公式本身（`latex`）、规范性引用文件清单条目（10.3.4）、参考文献条目（10.3.6）。
- **条款与附加信息边界（9.2、9.5.5、9.8.1.2、9.12.2）**：注、示例和表注属于附加信息，不应包含要求/指示/推荐/允许型条款（不得用「应」「宜」等）；图表脚注可包含要求型条款。引用表、图或条款表达要求/符合性时应使用规范性提示（「应符合表1的规定」），「见表1」仅用于资料性提示。
- **术语与表格规范（8.7.3.1、9.8.4、10.3.5、10.4.2.2）**：术语条目应给出英文对应词（除原文需大写外均小写）；定义写成可替换术语的名词性短语且用陈述型条款。每个表应有表头；各栏/行单位不同时将单位符号置于表头或行头名称下方（用 `\n` 换行），所有量单位相同时写中文陈述（如「单位为毫米」）；无内容的表数据单元格填一字线连接号 `"—"`，不要留空。
- **交叉引用与显式 `id`**：引用其他章条、图表、公式时用 `crossRef`，不要把「见5.2」之类编号写成死文本。`bibRef`、`termRef` 目前导不出 DOCX、HTML、PDF（见 2.2 的出件限制），需要出件时引用文献和术语先写成普通文字。需要被引用的节点先创建（写显式 `id`），再创建引用它的内容；同一批片段里先后顺序不限，目标是否存在由文档校验检查。

## 7. 替换节点（replace）与丢失内容

`replace` 把一个节点整体替换为片段。写作片段只能表达节点的一部分内容（见 2.4 与第 4 节里「暂不支持」的字段），所以对含有这类内容的节点，整体替换必然把它们丢掉。规则：

- **哪些节点受影响**：被替换的节点本身，或它的任何后代，含有片段表达不了的内容，如表格样式与列宽、图的资源引用与尺寸、公式的 MathML、TBX 语言集、结构化的参考文献字段、行内样式与脚注，以及警告、引文、代码块。替换章、条、附录时，只要里面有一处，整个替换就受影响。
- **事先查看**：读取节点的结果里 `replaceable` 为 `false` 时，`notReplaceable` 逐条列出将丢失的项与位置（如 `ir.rows[0].cells[0].columnWidths`）。
- **默认拒绝**：`replace` 遇到这样的节点，该操作报问题 `replace-loses-content`（`path` 为 `operations[i].nodeId`，`reason` 列出将丢失的项与位置），整批不生效，不会先替换、事后再警告。
- **显式接受**：确认可以丢失时，在该 `replace` 操作上加 `"acceptLoss": true`，操作才会执行；成功结果的 `warnings` 里保留一条 `replace-loses-content`，说明实际丢失了什么。`acceptLoss` 只允许出现在 `replace` 上，必须是布尔值（缺省为 `false`）；`insert`、`delete`、`move` 带上它会按未知字段报错。
- **`acceptLoss` 不放宽片段检查**：提交的 `content` 仍须是合法的写作片段。把读取节点得到的 IR 原样回传仍会被拒绝，因为其中带着暂不支持的字段，必须先把它们去掉。
- **想保留这些内容**：改为替换节点内部不含这些内容的子节点（如表格所在条里的某个段落），或对表格改用 `patch_table`（见第 9 节，可局部修改单元格、行、表注、表脚注、表题与单位，完整保留列宽、样式与合并信息），或在旁边用 `insert` 添加新内容。

接受丢失的操作示例（这是操作而不是片段，不带 `ses-example` 标记，不参与示例校验；规则由 `packages/io/src/documentOps` 的测试核对）：

```json
{
  "op": "replace",
  "nodeId": "tbl-styled",
  "acceptLoss": true,
  "content": [{ "kind": "table", "id": "tbl-styled", "caption": "带列宽的表", "rows": [["项目", "值"], ["甲", "乙"]] }]
}
```

## 8. 模板创作、占位变量与编排流程

当组织需要沉淀可复用的标准模板（预设标准编号前缀、提出/归口/发布单位、特定章条骨架以及封面徽标/封底版权页）时，可通过以下 MCP 模板工具完成创建与编排：

- **查询与读取**：`list_templates` 列出 6 套内置只读模板与组织自定义模板；`get_template` 返回模板的 `defaultMeta`、`coverLayout` 与正文 `outline`（或指定 `nodeId` / `container` 内容）。
- **创建与更新**：`create_template` 创建自定义模板（可从空白/内置模板派生 `fromTemplateId` 或从现有文档抽取 `fromDocumentId`，并可附带初始 `operations`），`update_template` 更新名称、预设元信息及 `coverLayout`。国家标准（`national`）与指导性技术文件（`guidance`）禁止使用 `coverLayout.logo.position = "replace_mark"`，封面徽标仅接受 PNG/JPEG base64 data URL（解码体积 ≤ 2 MB）。
- **骨架编排与占位变量**：`apply_template_operations` 复用与 `apply_operations` 相同的写作片段和乐观锁规则编排模板正文骨架。模板正文段落、前言、引言与章条中支持轻量占位变量（例如 `{{titleCn}}`、`{{proposer}}`、`{{technicalCommittee}}`、`{{applicant}}`、`{{issuer}}`）。
- **按模板建稿**：调用 `create_document` 并传入 `templateId` 时，系统会自动继承模板预设并替换已填写元信息对应的 `{{...}}` 变量；未填写或空白字段会保留 `{{变量}}` 字面量原文，由质量检查给出提示提醒作者补填。

模板骨架中含占位变量的段落示例：

```json ses-example context=foreword
[
  { "kind": "paragraph", "content": "本文件按照GB/T 1.1—2020《标准化工作导则　第1部分：标准化文件的结构和起草规则》的规定起草。" },
  { "kind": "paragraph", "content": "本文件由{{proposer}}提出。" },
  { "kind": "paragraph", "content": "本文件由{{technicalCommittee}}归口。" }
]
```

调用 `create_template` 工具示例（工具参数 JSON，不带 `ses-example` 标记）：

```json
{
  "name": "某学会团体标准通用模板",
  "baseType": "group",
  "defaultMeta": {
    "stdPrefix": "T/ACME",
    "issuer": "某标准化协会",
    "technicalCommittee": "某标准化协会技术委员会"
  },
  "operations": [
    {
      "op": "insert",
      "parent": "foreword",
      "position": "end",
      "content": [{ "kind": "paragraph", "content": "本文件由{{proposer}}提出。" }]
    }
  ]
}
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

