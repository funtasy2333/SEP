<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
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
