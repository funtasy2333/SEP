<!-- 自动生成：请勿手工编辑。来源：docs/wp9-authoring-reference.md -->
<!-- 更新命令：node scripts/plugin/sync-authoring-refs.mjs -->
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
