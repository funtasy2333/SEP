# 本地接入 MCP（WP9.3）

让本地 Agent 通过 stdio 或 Streamable HTTP 接入 SES。AI 新建文档、读取结构、写入内容、校验、出件，人同时在编辑器里修改同一份文档。本文只讲**本地部署**（服务端与 AI 客户端在同一台机器上）；云端部署（WP9.4）需要用户体系与鉴权，不适用本文。设计背景见 [WP9 人机共写方案](wp9-ai-coauthoring.md)。

## 1. 选择连接方式

- **一体化插件（推荐）**：[plugins/ses-standard-expert/README.md](../plugins/ses-standard-expert/README.md) 支持 Codex、Claude Code、Antigravity、WorkBuddy 与 Open Agent Plugins v1.1.0，整合标准化知识、审查工作流、`ses-editor` 技能、`ses` MCP 服务桥接与 CLI 批处理（`bin/ses-batch`）。在自动加载插件 MCP 的宿主（如 Codex、Claude Code、Antigravity）中安装插件后**不要**再手动重复注册 `ses` MCP 服务；**WorkBuddy** 实测仅加载插件技能、不支持插件内置 MCP，在「技能 → 套件 → `+` 添加市场（`https://github.com/funtasy2333/SEP`）」安装技能后，需按第 2 节或插件 README 中的通用提示词独立安装 `ses` MCP（Streamable HTTP 直连方式不变）。
- 本地 stdio 按需启动适合带有新版入口的 macOS 和 Windows 安装目录，配置后可直接进入第 2 节。
- HTTP 适合手动管理服务、使用自定义端口或仅有旧版安装包的用户。发行包可双击「启动SES」，源码开发可按以下步骤启动。

> **`content` 与 `structuredContent` 兼容策略**：日常业务工具（`list_documents`、`get_outline`、`get_node`、`validate_document`、`open_document_view` 等）继续同时返回单行紧凑 JSON 的 `content[0].text` 与结构化 `structuredContent`，兼顾纯文本客户端与 MCP Apps 卡片；`get_authoring_reference` 返回纯 Markdown 文本（无 `structuredContent`）；App 专用预览/会话工具仅返回短文本摘要与 `structuredContent`。

### 手动运行源码服务

1. 安装依赖：`pnpm install`；
2. 启动服务端，二选一：
   - 开发：`pnpm dev`（前端 5173 + 后端 3000），只要后端用 `pnpm dev:server`；
   - 生产式：`pnpm build` 后在 `packages/server` 目录执行 `pnpm start:prod`（即 `node dist/main`）。数据库在**启动目录**下的 `data/ses.db`，在别的目录启动会得到另一份空库；
3. 服务端默认监听 3000 端口，**只监听本机的 127.0.0.1**（见 4.1），MCP 端点是 **`http://127.0.0.1:3000/mcp`**（注意没有 `/api` 前缀）。改端口用环境变量 `PORT`。文档里统一写 `127.0.0.1`：`localhost` 在多数客户端也能用，但个别客户端会把 `localhost` 解析成 IPv6 的 `::1` 并且只尝试这一个地址，而服务端默认只监听 IPv4 回环，这样的客户端会连不上；
4. 人要看到 AI 的修改，在浏览器打开编辑器（开发时 http://localhost:5173）。AI 写入后，已打开的文档会自动载入并提示来源；有未保存的本地输入时会提示冲突，不会被静默覆盖；
5. 当前版本暂时关闭 PDF 导出，调用返回 503。可导出 DOCX、XML、HTML 或 JSON。

## 2. 配置本机 Agent

### 方式一，推荐用 stdio 按需启动

本机 Agent 与 SES 应在同一台电脑、同一用户环境中运行。**先检查 SES 目录是否有 `ses-mcp.command` 或 `ses-mcp.cmd`。** 已发布的 0.4.2 Preview 压缩包没有这些入口，可继续用 HTTP。请使用含入口和配套脚本的完整构建，勿单独复制入口。每个 Agent 只配置一种连接，保留原有工具授权。

按客户端格式合并 `ses`，把示例路径替换成实际绝对路径。macOS 示例适用于可执行的 `ses-mcp.command`。

```json
{
  "mcpServers": {
    "ses": { "command": "/Users/alice/Applications/SES/ses-mcp.command", "args": [] }
  }
}
```

Windows 由系统的 `cmd.exe` 运行脚本。支持参数数组的客户端中，含空格的路径也应作为一个参数传入。

```json
{
  "mcpServers": {
    "ses": {
      "command": "C:\\Windows\\System32\\cmd.exe",
      "args": ["/d", "/c", "C:\\Users\\Alice\\My SES\\ses-mcp.cmd"]
    }
  }
}
```

便携版使用内置 Node，可离线运行。源码版须让 Agent 找到 Node.js ≥20.19.0，首次安装依赖和构建需联网，建议预装 Node.js 24.24.0 和 pnpm 10.33.0。工具调用超时建议分别留到 120 秒、360 秒以上。若客户端超时不可调，可先手动启动 SES。

连接、列工具、预取卡片和恢复历史不会启动 SES。首次调用 `list_documents` 等业务工具会按需后台启动，请核对客户端的本地命令和工具授权。退出 Agent 后 SES 继续运行，结束时运行同目录的「退出SES」。

### 方式二：用 JSON 配置 Streamable HTTP

如果客户端使用 `mcpServers` 和 `type: "http"`，可在 MCP 设置中合并下面的 `ses` 条目。自定义 `PORT` 时请替换端口。

```json
{
  "mcpServers": {
    "ses": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp"
    }
  }
}
```

保存后重新连接，让 Agent 调用 `list_documents`。返回文档列表即表示接入成功，空列表也表示连接正常。

`export_document` 可以向本机允许的目录写入文件，建议保留客户端对该工具的逐次确认（见 4.2）。

## 3. 工具与典型流程

| 工具 | 用途 | 只读 |
|---|---|---|
| `open_document_view` | 按 `documentId` 打开，选填 `nodeId`。返回身份、版本、地址，支持 MCP Apps 时关联卡片 | 是 |
| `list_documents` | 列出文档摘要（id、标题、阶段、revision、updatedAt、archivedAt），支持 `query` / `includeArchived` / `limit` 过滤 | 是 |
| `create_document` | 按指定标准类型或 `templateId` 新建文档，生成封面、前言和前三章骨架，返回 `documentId`、`revision` 和 `editorUrl` 等信息 | 否 |
| `get_document_metadata` | 读取标题、阶段和元数据（含 revision） | 是 |
| `update_document_metadata` | 按 `baseRevision` 部分更新标题、阶段或元数据（默认关闭） | 否 |
| `get_outline` | 结构树（支持 `maxDepth`、`include` 分层浏览）；在编文档 nodeId 缺失或重复时默认会先补齐并保存（revision 可能加 1），传 `readOnly: true` 仅内存补齐 | 否* |
| `get_node` | 读取节点或容器（前言、引言、参考文献）内容，支持 `view: "summary"` 先读摘要、`view: "full"` 读完整结构；默认同样会先补齐 nodeId | 否* |
| `apply_operations` | 批量插入、替换、删除、移动节点及表格局部修改（`patch_table`），带 `baseRevision`，整批全有或全无；记为「AI 修改」，人可在版本面板回滚 | 否 |
| `validate_document` | 只读检查：文档问题 `problems`、各格式的导出前检查 `exports` 及智能校验质量报告 `quality`（`summaryOnly: true` 返回摘要，`maxIssues` 限制明细条数） | 是 |
| `export_document` | 导出 docx / xml / html / json；返回下载地址，可选保存到本机的允许目录 | 否 |
| `get_authoring_reference` | 写作说明分层参考：无参返回精简索引，传 `topic` / `topics` 按主题读取，传 `topic: "full"` 返回全文 | 是 |
| `list_templates` | 列出内置模板和自定义模板，查看标识、版本和只读状态 | 是 |
| `get_template` | 读取模板设置和正文结构，或按节点、容器读取内容 | 是 |
| `create_template` | 新建自定义模板，或从已有模板、文档派生 | 否 |
| `update_template` | 修改自定义模板的名称、默认元信息和封面版式等设置 | 否 |
| `apply_template_operations` | 批量插入、替换、删除或移动自定义模板的正文节点 | 否 |
| `apply_template` | 为已有在编文档套用或切换模板（默认开放，仅在用户明确要求时调用，需传 `baseRevision`） | 否 |

\* 只读审查时，`get_outline` 和 `get_node` 都须传 `readOnly: true`（包括容器和摘要）。此时仅在内存中补齐 id，不改变正文和 revision（归档文档始终仅在内存中补齐）。若返回 `nodeIdsRepaired: true`，临时 id 可在同一修订版内用于只读定位。获准修改后，先按默认模式重新读取并核对正式 id 和 revision。默认读取前会检查在编文档的 nodeId：缺失的补齐、重复的重新生成并保存（revision 加 1，发 system 事件，不生成版本记录），所以这两个工具在 MCP 的 annotations 里标为非只读（`readOnlyHint: false`，`destructiveHint: false`，`idempotentHint: true`）。nodeId 完整时不写库；补齐一次后重复调用结果相同。

典型流程（`initialize` 返回的说明里也有同样的要点）：

1. `get_authoring_reference` 按需了解写法；`list_documents` 找文档，或 `create_document` 新建；
2. `get_outline`（浏览时优先传 `maxDepth: 1` 或 `2`）→ `get_node`（定位时可先传 `view: "summary"`，修改前读默认完整结构）读到要改的位置；
3. `apply_operations` 写入，`baseRevision` 取最近一次读取或写入返回的 `revision`；
4. 收到 409 说明文档已被人或其他 AI 改过：**重新读取**，在新内容的基础上重新生成操作，不要只换上新的 `revision` 重发；
5. 写完调用 `validate_document`，可先传 `summaryOnly: true` 查看 `problemSummary`、`quality.summary` 和 `exports`。发现问题时去掉 `summaryOnly` 再读明细，逐项修正，确认目标格式的 `ok` 为 `true` 后再出件。
6. `export_document` 出件。不给 `outputPath` 只返回 `downloadUrl`（在浏览器中打开即可下载）；用户要文件时，把 `outputPath` 设为文件名（如 `规范.docx`），文件会保存到服务端的导出目录（默认是用户主目录下的 `SES-exports`，见 4.2），返回的 `savedTo` 是实际路径。
7. 打开文档或成功完成新建、导入、批量修改时，收尾调用一次 `open_document_view`，附上返回的 `editorUrl`。导入沿用新建和批量写入工具。多文档任务只展示指定的主文档，未指定时展示最后成功的一份。

接入后，可以直接告诉 Agent：「在 SES 里新建一份国家标准《……》，把范围写好，检查没问题后导出 docx。」想让文件直接落在某个工作目录里，先把该目录加入 `SES_MCP_OUTPUT_DIRS`（见 4.2）。

返回值要点：

- `validate_document` 默认返回 `{ revision, problems, exports: { docx, pdf, xml, html }, quality }`。`problems` 与 `apply_operations` 返回的问题同源，不含 `introduced`。各格式的导出前检查与 `export_document` 一致，返回 `{ ok: true }` 或 `{ ok: false, source, message, problems }`。`pdf.available` 另表示 PDF 管线是否可用。JSON 导出无需预检。
  - 传 `summaryOnly: true` 时，`problemSummary` 返回问题总数和各级数量，`quality` 保留 `profile`、`rulesVersion`、`summary` 和 `coverage`。响应省略 `problems` 和 `quality.issues`，预检失败的格式用 `problemCount` 代替问题列表。
  - 需要部分明细时，省略 `summaryOnly` 并传 `maxIssues`，分别限制 `problems`、`quality.issues` 和各格式的问题列表长度。发生截断时，查看 `truncated` 和 `problemSummary`。
- `export_document` → `{ format, filename, size, warnings, downloadUrl, savedTo? }`。文件内容不在结果里。`warnings` 与 REST 导出响应头 `X-SES-Export-Warnings` 同一来源（但不截断）；`downloadUrl` 用的是本次请求的 Host，即客户端连接服务端用的地址（按本文接入就是 `http://127.0.0.1:3000/...`）；`savedTo` 是文件实际保存的绝对路径。

`update_document_metadata` 默认关闭。部署者可在服务端启动环境或仓库根目录的 `.env` 中把 `SES_MCP_ALLOW_METADATA_WRITE` 设为 `1` 或 `true`。该开关适用于该服务端的所有 MCP 客户端。读取工具始终可用。

先用 `get_document_metadata` 读取文档设置，再把返回的 `revision` 作为 `baseRevision` 调用 `update_document_metadata`。例如，传入 `{ "documentId": 1, "baseRevision": 0, "meta": { "titleCn": "新名称", "titleEn": "" } }` 可修改中文名并清除英文名。省略的字段保留原值。只给 `meta.titleCn` 时，列表标题会同步。版本面板可将正文回退至某批 `apply_operations` 修改前的快照，之后的正文修改也会被撤销。`update_document_metadata` 和 `apply_template` 不生成这类快照。

### 按模板起草和编辑文档

在 MCP 中，`create_document` 用 `standardType` 选择内置模板（或用 `templateId` 指定模板），并用 `titleCn` 指定中文标题。可选类型有国家标准（`national`）、行业标准（`industry`）、地方标准（`local`）、团体标准（`group`）、企业标准（`enterprise`）和指导性技术文件（`guidance`）。已知发布单位、起草单位时，可分别传入 `issuer`、`applicant`。

**已有文档切换模板**时，仅在用户明确要求后调用 `apply_template`，传入 `documentId`、`templateId` 与最新 `baseRevision`。该工具默认开放，不受 `SES_MCP_ALLOW_METADATA_WRITE` 控制。它保留已有正文、前言与中文名称，但可更改标准类别、封面版式和元数据。`metaMode` 默认为 `fill_empty`，也可选择 `layout_only` 或 `overwrite`。

例如，把下面这段话发给 Agent：

> 请按企业标准模板新建《设备巡检记录规范》。在已有的“范围”章写入“本文件规定了设备巡检记录的填写、复核和归档要求，适用于生产设备的日常巡检。”保留其余章节，校验文档后把编辑器链接发给我。

Agent 可先用 `create_document` 创建文档，再用 `get_outline` 找到模板已有的“范围”章，读取其 `nodeId`。调用 `apply_operations` 时，以该章为写入目标，`baseRevision` 取最近一次读取返回的 `revision`。最后调用 `validate_document`，并返回创建时得到的 `editorUrl`。如果文档已经建好，直接从 `list_documents` 找到它，再读取和修改。

### 创建、编辑和复用自定义模板

> 请从内置团体标准模板派生一份名为“巡检规范”的模板，在“范围”章加入巡检适用范围的示例段落。保存模板后，用它新建《设备巡检记录规范》，把新文档的编辑器链接发给我。

1. 用 `list_templates` 找到源模板。内置模板只读，可调用 `create_template`，传入 `name` 和 `fromTemplateId`（例如 `builtin:group`）来创建可编辑的副本。也可以用 `fromDocumentId` 从已有文档派生。
2. 用 `get_template` 读取自定义模板的 `revision` 和 `outline`。修改说明、默认元信息或封面版式用 `update_template`；修改正文骨架用 `apply_template_operations`，节点标识取自模板自己的结构树。两种写入都用自定义模板的数字 `templateId` 和最新模板版本作为 `baseRevision`。
3. 用 `create_document` 传入模板的 `templateId` 和新文档的 `titleCn`（或用 `apply_template` 套用到已有文档）。新文档继承模板预设与正文骨架，正文里的 `{{titleCn}}` 等占位符在创建时替换。

## 4. 安全限制

### 4.1 只接受本机连接

本地部署没有登录鉴权，所以有两层限制。

**第一层：服务端默认只监听 127.0.0.1。** 局域网里的设备连不上服务端的任何接口（REST 和 `/mcp` 都一样）。默认只监听 IPv4 回环，不监听 `::1`，所以客户端要写 `127.0.0.1`（见第 1 节）。

要允许局域网访问（例如在另一台机器的浏览器里使用编辑器），设置环境变量 `SES_LISTEN_HOST`：`0.0.0.0` 监听所有 IPv4 网卡，也可以填某一块网卡的地址；空白按未设置处理。启动日志会打印实际监听的地址，监听的不是回环地址时还会打一条警告：「已监听非本机地址，REST 接口没有鉴权，局域网内的设备可以读写全部文档」。**这正是风险所在**：REST 接口（`/api/...`）没有鉴权，局域网内任何设备都能读写全部文档，只应在可信的网络里这样做。变量名不是 `HOST`：有些环境把 `HOST` 设成机器名，用它会让服务端意外绑到局域网地址，所以服务端不读 `HOST`。

**第二层：`/mcp` 的访问守卫**（与上一层互为双重保险，把监听地址改成局域网地址后依然有效）。三条必须同时满足，否则 403：

1. 连接来自回环地址（127.0.0.0/8、`::1`）；即使用 `SES_LISTEN_HOST` 把服务端放到了局域网上，局域网里的机器也连不上 `/mcp`；
2. `Host` 头是 `localhost`、`127.0.0.1` 或 `[::1]`（端口任意）——防止 DNS 重绑定；
3. 有 `Origin` 头时（浏览器发出的请求），必须是 `http://localhost`、`http://127.0.0.1` 或 `http://[::1]`（端口任意）——防止本机浏览器里的其他网页跨站调用。

因此不能通过 `http://<本机局域网地址>:3000/mcp` 或域名反向代理访问。没有登录鉴权意味着**本机上任何进程都能调用这些工具**，请只在自己的机器上使用。

注意：上面三条访问守卫只限制 `/mcp`。REST 接口（`/api/...`，包括 `downloadUrl` 指向的下载地址）也检查 `Host` 头（同样只接受 `localhost`、`127.0.0.1`、`[::1]`，另可用 `SES_ALLOWED_HOSTS` 追加，见 [ENVIRONMENT.md](../ENVIRONMENT.md)），用来防 DNS 重绑定，但没有鉴权；改了 `SES_LISTEN_HOST` 就不要把服务端暴露在不可信的网络里。

### 4.2 `outputPath`：把文件写到本机的允许目录

`export_document` 的 `outputPath` 让服务端把导出文件直接保存到本机，但**只能写到允许的目录里**，不能写到任意位置。

**允许的目录**：

- 默认只有**默认导出目录**：用户主目录下的 `SES-exports`（`~/SES-exports`，Windows 上是 `%USERPROFILE%\SES-exports`）。它不存在时，在首次写入前自动创建（在 Linux / macOS 上权限为 0700，仅所有者可访问）；
- 用环境变量 `SES_MCP_OUTPUT_DIRS` 指定自己的目录：多个目录用平台的路径分隔符隔开（Linux / macOS 用 `:`，Windows 用 `;`），**每一项必须是绝对路径**，相对路径和空项被忽略。例如 `SES_MCP_OUTPUT_DIRS=/home/me/work/reports:/home/me/Documents`。配置的目录必须**已经存在**，服务端不会替你创建；
- 配置了有效的目录后，只有这些目录是允许的（默认导出目录不再自动包含，要用请自己加进去）；没有配置、或者配置里没有任何有效项时，只允许默认导出目录。

**`outputPath` 怎么写**：

- 只给文件名（如 `规范.docx`）即可。文件名和相对路径（如 `草稿/规范.docx`，子目录须已存在）都相对于**第一个**允许目录解析，所以 AI 不需要知道任何目录；也可以给允许目录内的绝对路径；
- 扩展名与格式一致（`.docx` / `.html` / `.json`，XML 无图片时为 `.xml`、含图片时为 `.zip`，大小写不敏感），否则 400；
- 父目录必须已存在且是目录（默认导出目录本身除外，见上），服务端不会创建其他目录，否则 400；
- 不在允许的目录内 → 403，`code: "output-dir-not-allowed"`，消息里列出允许的目录，并提示「只给文件名即可保存到 <第一个目录>；要保存到其他目录，请用户把它加入 `SES_MCP_OUTPUT_DIRS`」。用 `..` 逃出允许目录、或允许目录里指向外部的符号链接目录都算不在其内：判断时对目标的父目录和每个允许目录取 `realpath`（解析符号链接后的真实路径），父目录必须等于某个允许目录或位于其内；
- 成功时返回的 `savedTo` 是文件实际保存的绝对路径，请告诉用户；
- 目标已存在时默认失败（409，`code: "file-exists"`）；`overwrite: true` 才会替换。不覆盖时用 `O_EXCL` 创建，目标是符号链接也会失败；覆盖时先写同目录临时文件再 `rename`，替换的是目录项本身（目标是符号链接时换掉的是链接，链接指向的文件不受影响），失败时清理临时文件；
- 其他写入失败（没有权限、目标是目录、磁盘满等）返回 4xx 和 `code`。错误消息里会带路径（返回给调用方本人），**服务端日志里不会有路径**。

**风险**：写入范围已经从「服务端进程有权限写的任何位置」收窄到允许目录，但允许目录里的文件仍然可能被替换：`overwrite: true` 可以替换同名文件。如果 AI 受到文档内容或其他来源的提示注入，可能被诱导覆盖允许目录中的文件，所以**不要把 `SES_MCP_OUTPUT_DIRS` 设成主目录、系统目录或存放重要文件的目录**，用一个专门放导出文件的目录。依靠的防线是：目录限制；默认不覆盖；客户端对 `export_document`（标注为 `destructiveHint`）的逐次确认；以及下面的开关。另外，目录检查与实际写入之间有一个极短的时间窗口，同一台机器上另一个有权限修改允许目录的进程理论上可以在这期间把目录换成符号链接；这需要对允许目录有写权限，不在本地单用户部署的防护范围内。

**关闭方式**：把环境变量 `SES_MCP_ALLOW_FILE_WRITE` 设为 `0` 或 `false`（大小写不敏感），之后给了 `outputPath` 一律 403（`code: "file-write-disabled"`），不给 `outputPath` 的导出照常，只返回 `downloadUrl`。其他取值（含未设置）均为允许。

**这是本地部署的能力，云端部署（WP9.4）必须关闭它。**

## 5. 环境变量

| 变量 | 默认 | 作用 |
|---|---|---|
| `PORT` | `3000` | 服务端端口；`downloadUrl` 取不到请求 Host 时回退到 `http://localhost:<PORT>` |
| `SES_LISTEN_HOST` | `127.0.0.1` | 服务端监听的地址，默认只接受本机连接；设为 `0.0.0.0` 等非回环地址允许局域网访问（REST 接口没有鉴权，启动时会打警告），见 4.1。空白按未设置处理。不要用 `HOST` |
| `SES_MCP_APPS` | 开启 | 设为 `0` 关闭 App 能力协商与卡片资源，保留 `open_document_view` 文本和链接。服务和 stdio 启动器需保持一致 |
| `SES_EDITOR_BASE_URL` | `http://localhost:5173` | `open_document_view`、`create_document` 返回的 `editorUrl` 的前缀（编辑器的地址）；空白按未设置处理，末尾的 `/` 会去掉 |
| `SES_MCP_ALLOW_METADATA_WRITE` | 关闭 | `1` / `true` 为所有 MCP 客户端启用 `update_document_metadata`。此开关不控制 `apply_template` |
| `SES_MCP_ALLOW_FILE_WRITE` | 允许 | `0` / `false` 时禁用 `outputPath`，见 4.2 |
| `SES_MCP_OUTPUT_DIRS` | 空（只允许 `~/SES-exports`） | `outputPath` 允许写入的目录；多个目录用 `:`（Windows 用 `;`）分隔，每项必须是绝对路径，相对路径与空项忽略；相对路径与文件名相对于第一个目录解析。未配置或没有有效项时只允许默认导出目录，见 4.2 |

设置方式：启动服务端前在 shell 里导出，或写进仓库根目录的 `.env`（已被 `.gitignore` 忽略；服务端启动时读取 `packages/server` 的上上级目录里的 `.env`，已存在的环境变量不会被覆盖）。`SES_MCP_*` 与 `SES_EDITOR_BASE_URL` 在每次调用时读取，`PORT` 与 `SES_LISTEN_HOST` 只在服务端启动时读取；`.env` 只在启动时加载，改了要重启服务端。

## 6. 已知限制

- **会话保存在内存里**：服务端重启后，客户端原来的会话失效（服务端返回 404），客户端需要重新 `initialize`。Claude Code 2.1.296 实测会自动重新建立会话；其他客户端未验证。会话空闲 24 小时失效，同时最多 100 个，满了淘汰最久未使用的；
- PDF 导出暂时关闭，返回 503（`pdf-export-disabled`）；
- `export_document` 不支持指定 DOCX 的创建时间（`docProps/core.xml` 里是导出时刻），两次导出的 DOCX 只有这一处不同；
- 若 `validate_document` 报告 `missing-id`，说明文档里有节点还没有 nodeId（多见于只在首页新建、从未在编辑器里打开过的文档）。`validate_document` 是只读的，不会补；获准修改后才可调用默认 `get_outline`（会补齐并保存）再校验；
- `problems` 与 `warnings` 不限条数；问题很多的文档，结果会很长；
- `outputPath` 的目录限制只在 Linux 上完整测试过。Windows 的 `;` 分隔与盘符绝对路径的解析有单元测试（用 `path.win32` 在 Linux 上验证），但 Windows 上的 `realpath`、符号链接与权限行为未验证；
- `outputPath` 的父目录不存在时先报 400（`parent-not-found`），不在允许目录内才报 403，所以调用方能从返回码区分出允许目录之外某个目录是否存在。这是检查顺序的结果（先确认目录，再用其真实路径判断是否在允许范围内），目录是否存在在本机上本来就不是秘密。

## 7. 卡片与选区

1. 只在可信的本机客户端授权本地命令、回环访问、资源、工具及外链。确认客户端允许把选区、上下文及文档标识交给模型，敏感内容请先脱敏。只配置 stdio 或 HTTP 之一，切换前断开旧连接。
2. 支持 MCP Apps 的宿主可加载 `ui://ses/document-view`（`text/html;profile=mcp-app`）。状态、预览和一次性握手授权通过资源代理或 App 专用工具获取。两者都缺失时使用文本链接。仅默认两个回环来源（`http://localhost:5173`、`http://127.0.0.1:5173`）可嵌入，自定义地址优先用外链。
3. 编辑器通过同源 REST 保存。划选后点「添加到对话」，等待保存和版本核对。宿主可能将引用附在输入框中，需自行发送。弹窗内的「确认发送到对话」可能直接发出，取消不会发送。拒绝或结果不明时先检查输入框和已发消息，再决定是否手动复制。
4. 要求 Agent 修改前核对 `documentId`、`uid`、`revision` 及原文上下文。身份变化立即停止，定位不唯一或仅引用时先澄清。核实后批量提交一次，检查版本历史中的来源。仅能可靠归因的同版 AI 节点会高亮约三秒。预览提交引用后仅在可见时短期刷新（60 秒），之后可手动刷新。
5. 冲突时先保留本地内容。嵌入模式可选「稍后处理」并复制文字，重新加载会放弃未保存的修改。重开后检查「本地草稿」，版本不一致先另存 JSON，再人工合并。宿主限制存储、清理数据或突然关闭时，尚未记录的修改可能丢失。切换版本前请确认已保存。

## 8. 故障排查与回退

| 现象 | 处理 |
| --- | --- |
| 能列工具，首次调用失败 | 连接和离线发现不验证服务可用。检查入口可执行权限、Agent 的 PATH、工作目录写权限和 `.ses-run/mcp-start.log`。源码入口本身就需要 Node。冷启动上限为便携版 60 秒、源码版 300 秒，超时后先核查服务和文档状态。 |
| 端口占用、实例不匹配 | 启动器核对本目录、快照、服务和编辑器，使用 3000 和 5173。不要接管另一份安装或强杀未知进程。核实原目录后用其退出脚本，或改为直连目标 HTTP 服务。 |
| 历史卡片离线 | 普通资源读取不会唤起 SES。支持启动器的宿主可明确点击启动按钮，或主动调用业务工具。HTTP 直连先手动启动，重连后重新打开文档。旧卡片缺少 uid 时也需重新打开。 |
| 只有链接、预览、授权失败或握手超时 | 检查是否启用 Apps、是否允许嵌套和回环、宿主是否转发资源或 App 工具及私有元数据。明确拦截会显示策略提示，握手约五秒未完成会尝试预览。归档文档只读。可从对话正文链接编辑，不要关闭浏览器安全策略。 |
| 写入响应丢失或 409 | 先读当前版本、正文和历史，核实是否已经生效。不要直接重发。启动器只在明确的未知会话响应后重新握手并重试一次。 |
| 正在升级 | 升级前先退出连接启动器的客户端。升级锁存在时，已连接的客户端仍可离线枚举工具，业务调用受阻。Windows 新连接会在启动时退出并向标准错误输出提示，避免占用回滚需要替换的 Node。等待升级或自动回滚完成，重启客户端刷新快照。不要手删锁或混用不同版本的入口、运行时和快照。 |

紧急回退时先保存或导出草稿，断开客户端，用「退出SES」停服。将服务和启动器环境中的 `SES_MCP_APPS` 都设为 `0`，仅保留原 HTTP 配置，手动重启并刷新工具清单。检查工具、链接、保存和历史。发行包更新失败时按原升级机制恢复匹配的程序文件和数据库备份，保留用户配置。

[宿主实测与验收清单](issue-163-hosts.md)记录具体系统、版本和限制。当前没有三款桌面宿主在双平台两种传输下完整通过的证据。TUI 仅按文本和链接使用。
