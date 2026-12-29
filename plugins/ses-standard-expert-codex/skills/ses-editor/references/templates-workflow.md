# 模板管理与按模板建稿（低频）

所有模板工具均在描述中标注 `[模板]` 前缀，用于组织自定义标准模板的创建、维护与套用。

## 典型流程

1. **查看可用模板**：`list_templates` 返回 6 套内置只读模板（如 `builtin:national`、`builtin:group`、`builtin:enterprise`）及组织自定义模板。
2. **检查模板结构**：`get_template({ templateId })` 返回 `defaultMeta`、`coverLayout` 与 `outline`；也可传 `nodeId` 或 `container` 读取局部内容。
3. **派生或新建自定义模板**：`create_template({ name, fromTemplateId: "builtin:group", defaultMeta, operations? })` 或从已有文档 `fromDocumentId` 派生。正文片段支持占位变量（如 `{{titleCn}}`、`{{proposer}}`、`{{technicalCommittee}}`、`{{applicant}}`、`{{issuer}}`）。
4. **更新自定义模板**：`update_template` 更新元信息/封面/封底版式；`apply_template_operations` 编排正文骨架（均使用模板数字 `templateId` 与模板 `revision`）。
5. **按模板新建文档**：`create_document({ templateId, titleCn })`。
6. **为已有文档套用/切换模板**（保留正文与前言，不覆盖 `titleCn`）：仅在用户明确要求时调用 `apply_template({ documentId, baseRevision, templateId, metaMode })`（`metaMode` 可选 `fill_empty` / `layout_only` / `overwrite`）。
