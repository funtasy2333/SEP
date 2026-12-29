# CLI 批处理操作（ses-batch）

通过 SES 的 HTTP MCP 端点批量读取、校验、导出和应用修改。**禁止直连 SQLite 数据库**，完全复用服务层的权限、校验、乐观锁和版本历史（版本记录 `client` 为 `ses-batch-cli`）。

入口（位于插件根目录）：
- macOS / Linux：`./bin/ses-batch`
- Windows：`.\bin\ses-batch.cmd`
- 或直接：`node scripts/ses-batch.cjs`

## 通用参数

- `--url <http://127.0.0.1:3000/mcp>`（或环境变量 `SES_MCP_URL`）
- `--auto-start`：仅对默认端点调用本地 SES 启动器，校验实例归属并按需启动。自定义地址须自行提供运行中的服务
- `--summary <path>`：把机器可读 JSON 摘要写入文件（同时 stdout 输出摘要）

## 子命令

1. **批量读取**
```bash
./bin/ses-batch read --read-only --manifest read-list.json --out-dir ./batch-out --summary read-summary.json
```
清单项：`{ "id": "doc1", "documentId": 1, "action": "outline" | "node" | "container" | "metadata", "nodeId"?: "...", "container"?: "...", "view"?: "summary" | "full" }`。
只读审查应使用 `--read-only`，也可以在单项设置 `"readOnly": true`。结构树、节点和容器均只在内存中补齐缺失或重复的 id。返回 `nodeIdsRepaired:true` 时，须在获准写入后重新读取正式 id 与修订号。旧服务不支持时该项失败，不降级为可能写库的读取。

指定 `--out-dir` 后，超过 `--inline-limit`（默认 16384 字节）的结果写入带 id 摘要值的文件，路径见 `outputPath`。

2. **批量校验**
```bash
./bin/ses-batch validate --manifest docs.json --summary-only --summary validate-summary.json
```
清单项：`{ "id": "doc1", "documentId": 1, "summaryOnly"?: true, "maxIssues"?: 50 }`。

校验也支持 `--out-dir` 和 `--inline-limit`。落盘后，报告保留问题计数、各格式导出状态和截断标记。完整响应见 `outputPath`。

3. **批量导出**
```bash
./bin/ses-batch export --manifest exports.json --format docx --summary export-summary.json
```
清单项：`{ "id": "doc1", "documentId": 1, "format"?: "docx", "outputPath"?: "规范1.docx", "overwrite"?: false }`。受服务端 `SES_MCP_OUTPUT_DIRS` / `SES_MCP_ALLOW_FILE_WRITE` 限制。

4. **批量应用修改（支持预览与幂等重试）**
```bash
# 先预览（不写入）
./bin/ses-batch apply --manifest edits.json --dry-run --summary preview.json

# 正式执行（记录状态文件，重试时自动跳过已成功项）
./bin/ses-batch apply --manifest edits.json --state-file apply.state.json --summary apply-summary.json
```
清单项：`{ "id": "edit-1", "documentId": 1, "baseRevision": 2, "operations": [...], "note": "批处理修正" }`。
- `--dry-run` 只核对修订号、归档状态和结构树引用，不执行修改或完整模拟操作。使用 `--stop-on-conflict` 时，预览和正式执行都会在首次冲突后跳过余项。
- 清单、摘要和状态文件路径须各不相同。正式执行指定 `--summary` 但未指定 `--state-file` 时，默认写入 `<摘要路径>.state.json`。
- 遇 `409` 版本冲突：标记 `status: "conflict"` 并记录 `expectedRevision` / `actualRevision`，绝不静默重试。
- 重试同一命令时，已成功写入且记在 `--state-file` 中的项会跳过（`skipped-already-applied`），不会重复写入。
- 退出码：`0` 全部成功/跳过；`1` 存在失败或冲突；`2` 参数、清单或连接错误。
