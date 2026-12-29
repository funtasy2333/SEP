<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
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
