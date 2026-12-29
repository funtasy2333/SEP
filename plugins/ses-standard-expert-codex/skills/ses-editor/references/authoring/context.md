<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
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
