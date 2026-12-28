<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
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
