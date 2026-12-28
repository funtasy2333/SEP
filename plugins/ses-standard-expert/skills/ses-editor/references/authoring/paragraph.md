<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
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

> 提示：加粗、上/下标、交叉引用、行内公式等标记写法见 `topic: "overview"`（第 2.2 节）。
