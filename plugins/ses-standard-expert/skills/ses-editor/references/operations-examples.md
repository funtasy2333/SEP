# 常见 MCP 操作示例

仅在需要构造复杂 `apply_operations` 请求体时读取。

## 1. 插入段落到指定章末尾

```json
{
  "documentId": 1,
  "baseRevision": 0,
  "operations": [
    {
      "op": "insert",
      "parent": "ch-scope",
      "position": "end",
      "content": ["本文件规定了……的要求，适用于……。"]
    }
  ],
  "note": "补充范围正文"
}
```

## 2. 替换单个节点（保留其他内容）

先用 `get_node({ documentId, nodeId })` 读取节点；检查 `replaceable`：
- 若为 `true`，直接提交 `replace`：
```json
{
  "documentId": 1,
  "baseRevision": 3,
  "operations": [
    {
      "op": "replace",
      "nodeId": "p-123",
      "content": [{ "kind": "paragraph", "content": "修改后的正文。" }]
    }
  ]
}
```
- 若为 `false` 且为表格，优先改用 `patch_table` 局部更新；仅在明确告知用户并获确认后才设 `acceptLoss: true`。

## 3. 局部更新表格单元格与表注

```json
{
  "documentId": 1,
  "baseRevision": 4,
  "operations": [
    {
      "op": "patch_table",
      "nodeId": "tbl-1",
      "patches": [
        { "action": "set_cell", "row": 1, "col": 1, "content": "10" },
        { "action": "add_note", "content": "本表数值在标准状态下测得。" }
      ]
    }
  ]
}
```

## 4. 校验与导出

```json
{ "documentId": 1, "summaryOnly": true }
```

```json
{ "documentId": 1, "format": "docx", "outputPath": "示例标准.docx" }
```
