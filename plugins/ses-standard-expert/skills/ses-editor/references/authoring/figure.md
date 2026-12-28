<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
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
