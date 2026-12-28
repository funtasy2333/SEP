# #163 · 宿主实测记录（Codex、Antigravity、WorkBuddy）

当前构建的结果、缺口和复测方法见[第 11 节](#11-当前验收范围)。第 1～10 节保留各阶段的测试条件和当时结论。

2026-12-23 · [实施计划 T01](https://github.com/funtasy2333/SEP/issues/163#issuecomment-7983272518) · SEP 主线 `f1d30c1`（0.4.1 Preview）· Linux x86_64 · Codex CLI / app-server 0.159.2 · Node 24.19.0 · MCP SDK 1.32.3。

**决定**　可以继续实现 HTTP 工具、资源和纯文本兜底。暂不将 Codex 桌面端列为完整支持。当前环境运行了真实 Codex 后端和独立的 Chromium 测试，没有可操作的 macOS 或 Windows Codex 桌面会话。两段测试之间缺少桌面客户端的实际渲染与授权行为。

## 1. Codex 后端

用临时 CODEX_HOME、临时线程和本地 Responses 测试端点启动 `codex app-server --stdio`，开启 experimentalApi。下表的传输指 Codex 到探针的连接。客户端一次传空 extensions，一次显式声明 `io.modelcontextprotocol/ui` 及 MIME。探针故意在两种模式下都返回工具 UI 元数据，以独立测量是否透传。未调用云端模型。

| 接入 | 测试客户端声明 UI | 探针在 initialize 看到 UI / MIME | 工具 UI 元数据 | HTML + CSP / JSON | 普通工具 / app-only 进入模型请求 |
| --- | --- | --- | --- | --- | --- |
| stdio | 否 | 否 / 否 | 保留 | 通过 / 通过 | 是 / 否 |
| HTTP | 否 | 否 / 否 | 保留 | 通过 / 通过 | 是 / 否 |
| stdio | 是 | 是 / 是 | 保留 | 通过 / 通过 | 是 / 否 |
| HTTP | 是 | 是 / 是 | 保留 | 通过 / 通过 | 是 / 否 |

- `mcpServerStatus/list` 返回普通工具、仅 App 可用的工具及其 visibility。等发现完成后，实测本地 Responses 请求的 tools 里有普通工具，没有仅 App 工具。直接读取清单无法判断模型可见性。一次未等待发现的冷启动未看到普通工具，故脚本先完成发现再断言。此观察不足以确定宿主界面的首轮行为。
- 由脚本调用 `mcpServer/tool/call` 和 `mcpServer/resource/read`，验证 request/response 的 `_meta`、JSON 文本与 structuredContent、`ui://ses/document-view`、`ses://probe/status` 和两项 frameDomains。成功读取资源不能证明桌面端自动渲染、允许普通 iframe 读取、执行 CSP 或免授权。也不能据元数据透传推断票据对模型保密。
- 规划建议：按会话协商 MIME，未声明时保留普通工具和可复制链接。只有卡片能实际调用 app-only 工具并通过授权测试后，才展示显式启动按钮。禁止以预取或普通读取启动 SES。
- 未设置 `tool_timeout_sec`。对显式声明 UI 的两个连接，同时发起一次有意延迟 65 秒的工具请求。stdio 耗时 65,007 ms，HTTP 耗时 65,013 ms，均收到完整响应。探针自身等待上限为 78 秒。这里只测到下界，不能推断桌面端的最大等待时间或源码模式 300 秒能否完成。未实际触发 SES 冷启动。

证据见 [四组调用和两条计时记录](../spike/mcp-apps/codex-linux.jsonl)。四组结果的 `uiDeclared` 来自探针在 MCP 握手中收到的能力，`clientRequestedUI` 是测试客户端的输入。两者相符说明能力可以透传。桌面端是否主动声明仍未知。

## 2. 独立浏览器与协议验证

| 检查 | 观察 |
| --- | --- |
| 发现和预取 | stdio 和 HTTP 都经过 SDK 客户端验证，测试进程禁用创建子进程。外壳 6,633 字节。端口冲突拒绝启动，跨站 HTTP Origin 返回 403 |
| 模拟宿主 + 合成页面 | Chromium 154.0.8037.57 验证握手、手动读取 JSON、双地址 ready、选区及右键、拒绝非父窗口的销毁消息、取消零发送和确认一次发送 |
| 真实编辑器 + 模拟双层 iframe | 0.4.1 Preview 构建产物，隔离 SQLite。两种 5173 地址均完成打开、输入、撤销、自动 PUT、重开、外部 PUT、接收匹配 documentId 和 revision 的 document-changed 事件及正文刷新 |

浏览器测试指定 localhost 解析到 127.0.0.1，使用 allow-scripts 和 allow-same-origin，没有复刻桌面端的额外限制。外部更新来自测试 REST 客户端，来源为 human。测试使用原编辑器，尚无专门的 embed 路由逻辑、双向票据、卡片回收保护或 AI 高亮。上述三项合计 5 个测试，全部通过。

## 3. Codex Desktop 尚待实测

| 系统 / 接入 | 卡片自动渲染 | 双地址嵌套 | 资源与 App 工具授权 | 回填或直发 | 全屏 / 外链 / 复制 | 历史重开与回收 |
| --- | --- | --- | --- | --- | --- | --- |
| macOS stdio | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| macOS HTTP | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| Windows stdio | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |
| Windows HTTP | 未测 | 未测 | 未测 | 未测 | 未测 | 未测 |

在完整解压的探针包根目录运行 `node desktop.mjs`，或在安装依赖后的项目根目录运行 `node spike/mcp-apps/desktop.mjs`。需要 Node ≥20.19.0。请先退出正式 SES，保证 5173 和 3100 空闲。脚本只启动本机合成测试页和只读探针，打印绝对路径配置，无需真实文档。

1. 每次仅配置一个 MCP 服务。HTTP 使用 `http://127.0.0.1:3100/mcp`。stdio 按输出直接指定 Node 和 probe.mjs，避免包管理器输出干扰协议。重新加载配置，在全新测试会话使用下方提示。
2. 如果只有文本，记录 uiDeclared 和 htmlDeclared。若出现卡片，记录卡片显示的 hostInfo、协议版本、桌面版本和系统版本。分别点击 JSON、仅 App 工具、localhost 和 127.0.0.1，记录授权、选区及右键行为。
3. 测试全屏、外链和复制，核对实际 UI。复制会覆盖剪贴板。测试消息先点取消，再按需确认。确认可能触发模型回复。区分填入草稿、立即发送、拒绝及失败。切换会话再回看，检查重载。此处不使用真实编辑器做未授权的文档写入。
4. 移除临时配置，按 Ctrl+C 停止探针。仅提交脱敏结果。通过卡片测试后仍须在目标桌面端用隔离的真实 SES 完成保存与重开的整条路径。

> 请仅调用一次 ses_probe 工具，在对话中展示返回的页面。如果只得到文本，请列出 uiDeclared 和 htmlDeclared 值。不要调用其他工具，也不要另外打开浏览器。

## 4. 开发者复现

根目录执行。先按仓库说明安装依赖，构建服务和编辑器。需要原生 Codex 可执行文件及 Playwright Chromium，也可设置 CHROMIUM_PATH 指向系统 Chromium。最后两项浏览器测试独占 5173，必须串行执行。JSONL 输出写至 stdout，诊断走 stderr。

```bash
pnpm install --frozen-lockfile
pnpm build:server
pnpm build:client
node --test --test-concurrency=1 spike/mcp-apps/*.test.mjs
node spike/mcp-apps/codex.mjs --measure-timeout
```

只测 Codex 后端可以直接执行 `pnpm --filter @ses/server probe:codex`，默认跳过 65 秒计时。只启动 MCP HTTP 探针可执行 `pnpm --filter @ses/server probe:mcp --transport http`。本次隔离构建使用 pnpm 10.34.6 冻结锁文件并跳过安装脚本，复用相同版本的 better-sqlite3 12.8.0 原生模块。服务端用 nest build，前端用 vite build。没有运行全仓库回归。

## 5. Antigravity Desktop 2.43.0（macOS）实测记录

2026-12-23 · macOS 27.2.1（Build `26B131`）· Antigravity Desktop `2.43.0`（无 `agy` CLI）· SEP 主线 `f1d30c1`（0.4.1 Preview）· Node `v24.22.3`（临时插件 stdio 使用本机 `/opt/homebrew/bin/node`）· MCP SDK `1.32.3`。

**结论**　Antigravity Desktop 2.43.0 在 **stdio** 与 **Streamable HTTP** 两种传输下均支持 MCP Apps 自动渲染、隔离沙箱 iframe 握手、隐藏并免确认调用 `app-only` 工具，且在 `https://*.scf.usercontent.goog` 外壳内**双回环地址（`localhost` / `127.0.0.1`）嵌套与同源 GET/PUT/SSE 全部通过**，工具等待均实测通过 65 秒——**内嵌编辑技术路线成立**。同时实锤四项约束：① `resources/read` 代理动态 `ses://` 资源返回 `-32002 Resource not found`（`hostCapabilities` 不含 `resources`）；② `availableDisplayModes` 仅 `["inline"]`，`fullscreen` 返回 `inline`；③ `ui/message` 确认后**直接发送**进对话，`navigator.clipboard.writeText` 被 Permissions Policy 拦截；④ HTTP 服务端重启导致原会话返回 404 / `-32001` 时宿主未自动重新 `initialize`。

### 5.1 实测结果对照表

> 为避让本机运行中的真实 SES（`3000`/`5173`）与另一 worktree 占用的 `3100`，本次隔离测试使用临时插件目录注册 `probe_stdio`（不绑端口）与 `probe_http`（`http://127.0.0.1:3101/mcp` + 隔离合成靶场 `15173`），测试完成后已清理临时插件与探针进程。全程未使用真实文档正文或令牌。

| 验证项 | stdio | Streamable HTTP | 实测证据 / 备注 |
| --- | --- | --- | --- |
| 插件自动发现与接入 | 通过 | 通过 | 插件 `mcp_config.json` 原生支持 `command/args`（stdio）与 `url`（HTTP） |
| 发现阶段零副作用（`starts == 0`） | 通过 | 通过 | 仅触发 `initialize` 与 `tools/list`，未提前调用 `resources/read` |
| `initialize` 声明 UI 扩展与 MIME | 是 | 是 | `clientInfo={"name":"antigravity-client","version":"v1.0.0"}`，声明 `io.modelcontextprotocol/ui: {"mimeTypes":["text/html;profile=mcp-app"]}` 与 `com.google.antigravity/ui`（`entrypoints: ["aux_pane","global","file"]`, `tabKeys: ["resourceUri"]`） |
| `probe_open_view` 自动拉取并渲染外壳 | 通过 | 通过 | 自动调用 `resources/read` 拉取 `ui://probe/app.html`（`text/html;profile=mcp-app`） |
| `ui/initialize` 握手与 `hostContext` | 通过 | 通过 | `hostInfo.name="Antigravity"`，每次挂载获得独立 `https://<随机子域>.scf.usercontent.goog`；`displayMode="inline"`、`availableDisplayModes=["inline"]`、`theme="dark"`、`platform="web"`、`locale="zh-CN"`、`maxHeight=800`、`styleVarCount=31`、`localStorage`/`sessionStorage` 可用 |
| `hostCapabilities` 上报内容 | 已记录 | 已记录 | 仅含 `openLinks`、`message`、`serverTools`、`updateModelContext`；**不含 `resources`** |
| `app-only` 工具对模型隐藏 | 通过 | 通过 | `visibility: ["app"]` 的工具未出现在本会话模型工具清单中 |
| iframe 通过 `serverTools` 调用 `app-only` 工具 | 通过 | 通过 | 免授权成功调用 `probe_record_event` 与 `probe_app_only_ping`（`{"ok":true,"pong":true,"starts":0}`） |
| `resources/read` 代理（`ses://probe/*`） | 不支持 | 不支持 | `status`/`preview`/`missing` 均返回 `-32002 Resource not found` |
| `displayMode: fullscreen` / `inline` | 不支持 / 通过 | 不支持 / 通过 | 请求 `fullscreen` 返回 `actual=inline`；`inline` 返回 `actual=inline` |
| 双地址嵌套（合成靶场 `15173`）与同源 GET/PUT/SSE | 通过 | 通过 | `http://localhost:15173` 与 `http://127.0.0.1:15173` 均完成 `boot`、`GET 200`、`PUT 200`（rev 递增）、`SSE` 事件接收 |
| 双地址嵌套 `5173`（仅 `onload`，零写入） | 通过（`onload`） | 通过（`onload`） | `http://localhost:5173` 与 `http://127.0.0.1:5173` 均触发 `onload`；真实隔离库保存/重开仍待验证 |
| `ui/message`（直发 vs 回填） | 通过（直接发送） | 未测 | `stdio` 确认后返回 `{}` 并直接作为用户消息发入对话；取消路径与 `http` 侧未测 |
| `ui/open-link` | 未测 | 通过（`127.0.0.1:5173`） | `http` 对 `http://127.0.0.1:5173` 返回 `{}`；`stdio` 与 `localhost:5173` 未测 |
| 外壳剪贴板 `navigator.clipboard.writeText` | 拒绝 | 未测 | 报 `Permissions policy` 拦截（`https://crbug.com/414348233`） |
| `ui/resource-teardown` 关闭/重挂载回调 | 未触发 | 未触发 | 同一会话内 `ui/initialize` 多次触发（origin 更换），未收到 `ui/resource-teardown` |
| 模拟延迟 65 秒（`probe_delay(65000)`） | 通过（`1m5s`） | 通过（`1m5s`） | 返回 `{"delayedMs":65000,"starts":0}`；仅验证下界 ≥65s，未测最大超时上限 |
| HTTP 服务端重启后自动重建会话 | 不适用 | 拒绝（未自动恢复） | 原 session 返回 404/`-32001` 后报 `standalone SSE stream: failed to connect (session ID: <redacted>): session not found`，新实例收到 0 次 `initialize` |
| `ui/update-model-context` 上下文胶囊 | 未测 | 未测 | 本次人工点击未触发，待后续单独验证 |
| 嵌套内撤销（`Cmd+Z`）、右键菜单、复制 | 未测 | 未测 | 本次日志未捕获到靶场内 `undo`/`contextmenu`/`clipboard` 事件，待真实 5173 隔离库一并实测 |
| Windows Antigravity | 未测 | 未测 | 本次仅测 macOS 27.2.1 |

脱敏原始记录见 [antigravity-macos.jsonl](../spike/mcp-apps/antigravity-macos.jsonl)。

### 5.2 对后续任务（T03–T11）的实测启发

1. **内嵌编辑技术路线成立**：`https://<随机子域>.scf.usercontent.goog` 外壳通过 `_meta.ui.csp.frameDomains` 可同时嵌套 `http://localhost:*` 与 `http://127.0.0.1:*`，且内层同源 `GET`/`PUT`/`SSE` 全部畅通，无 Mixed Content 阻断。
2. **动态数据通道必须走 `app-only` 工具**：Antigravity 的 `hostCapabilities` 不提供 `resources`，且 iframe 调用 `resources/read` 实测返回 `-32002 Resource not found`；T03/T04 会话票据（`viewTicket`）与只读预览读取应通过 `app-only` 工具（`serverTools`）提供，实测对模型隐藏且免授权可调。
3. **消息直发与剪贴板受限**：`ui/message` 确认即直接发入对话（非仅回填草稿），T07 必须保留明确二次确认；`navigator.clipboard.writeText` 受 Permissions Policy 拦截，T08 降级复制区须提供可选中只读文本框 / 手动 `Cmd+C` 兜底。
4. **无全屏模式**：`availableDisplayModes` 仅 `["inline"]`，T03/T08 应按宿主能力隐藏全屏按钮；后续可评估 `com.google.antigravity/ui` 的 `aux_pane` / `global` 入口作为大图编辑体验增强。
5. **草稿与保存**：每次重新挂载都会分配新的 `https://<随机子域>.scf.usercontent.goog` 源且未观察到 `ui/resource-teardown`，不能依赖 teardown 回调或外层 iframe `localStorage` 持久化；草稿恢复需靠服务端或嵌套同源页面主动落盘。
6. **HTTP 重启恢复**：Antigravity 2.43.0 在服务端重启导致旧 `mcp-session-id` 失效时不会自动重新 `initialize`；T11 本地 `ses-mcp` stdio 启动器在收到 404/`-32001` 时代理重建会话非常关键。
7. **首轮冷启动等待**：`stdio` 与 `HTTP` 均通过 65 秒单次工具等待，便携版 60 秒冷启动目标在该等待下界内可行；源码版 300 秒上限仍待后续专项验证。

## 6. Codex macOS · T03 实测进度

2026-12-24，macOS 27.2.1，Codex Desktop 应用版本 `26.1218.51550`，随应用安装的 Codex app-server `0.180.0-alpha.5.1`，SES 提交 `9059c18e`。使用隔离 SQLite 和合成文档 `SES T03 Codex 桌面测试稿`，通过 Streamable HTTP 接入。测试实例使用独立的回环端口。

| 环节 | 结果 | 证据 |
| --- | --- | --- |
| Codex 后端，省略 UI MIME | 通过 | SES 收到的 `initialize` 无对应 MIME。`open_document_view` 可调用，清单无 UI 绑定，文本与结构化结果一致，文档版本为 0 |
| Codex 后端，显式声明 UI MIME | 通过 | SES 收到 MIME 声明。工具绑定 `ui://ses/document-view`，主动 `resources/read` 返回 145,581 字节 HTML，`frameDomains` 包含两个 5173 回环来源 |
| 隔离工作台链接 | 通过 | Chrome 直接打开地址后显示目标文档、工具栏和正文，文档 ID 为 1 |
| Codex Desktop 能力声明、自动读取和渲染 | 通过 | 桌面会话的 `initialize` 声明了 UI MIME，调用后宿主读取外壳。截图显示正确的文档标题、地址、复制按钮和全屏入口。全屏切换未实测 |
| Codex Desktop「在 SES 中打开」 | 未通过 | 新版卡片显示「已请求打开工作台」，表明 `ui/open-link` 返回了无错误的响应。用户未看到工作台打开，无法把后续页面请求归因于该按钮 |
| Codex Desktop 卡片「复制地址」 | 未通过 | 用户报告未能复制。旧版截图显示手动复制提示，无法确认剪贴板权限或键盘复制结果 |

外壳的打开请求有即时状态和 5 秒超时。受限 Chromium 沙箱验证了接受、拒绝和超时三种反馈。新增标准剪贴板写入权限声明，点击复制时先选中地址并保留键盘复制提示。`open_document_view` 额外返回工作台 Markdown 链接，引导助手在对话正文展示。Codex 卡片内的打开和复制仍待复测。

使用提交 `00fc1c5d` 复测后，用户确认 Codex 卡片仍无法打开工作台。截图显示新版的「已请求打开工作台。若未打开，请使用对话中的工作台链接」，与 `ui/open-link` 收到无错误应答一致。03:03 UTC 的工具调用和外壳读取均返回 HTTP 200，开始独立导航验证前未观察到 `/editor/1` 的页面请求。随后直接在同一 Codex Desktop 的内置浏览器打开 `http://127.0.0.1:13163/editor/1`，确认显示测试稿标题和正文。该证据将问题缩小到卡片触发的宿主导航路径，具体宿主原因尚未确认。对话正文链接和新版卡片的实际剪贴板写入仍未单独验收。

桌面复现使用临时 HTTP 服务 `ses_t03_codex`。新开本地对话，仅调用一次 `open_document_view({"documentId":1})`。卡片出现后核对标题、可选中的地址、宿主允许的全屏入口，并点击「在 SES 中打开」核对浏览器是否显示测试文档。保留脱敏的界面证据和 MCP 方法记录。T03 的真实 SES 接入仅覆盖 HTTP。

## 7. Antigravity macOS · T03 实测

2026-12-24，Antigravity Desktop `2.43.0`，macOS `27.2.1`，SES 提交 `00fc1c5d`。用户通过 Streamable HTTP 连接隔离测试实例，并提供桌面截图和交互结果。

| 环节 | 结果 | 证据 |
| --- | --- | --- |
| 能力协商与卡片渲染 | 通过 | SES 收到 `antigravity-client` 的 UI MIME 声明，`open_document_view` 和外壳读取均返回 HTTP 200。截图显示测试稿标题与地址 |
| 卡片「在 SES 中打开」 | 通过（用户实测） | 用户确认工作台正常打开。服务端同期记录了 `/editor/1` 的 HTTP 304 缓存校验 |
| 卡片「复制地址」 | 通过（用户实测） | 用户报告复制正常，截图显示「已复制地址」。本次资源声明了 `clipboardWrite`。本次实测未单独留存粘贴内容，也未单独隔离权限声明的影响 |
| 卡片全屏入口 | 按能力隐藏 | 截图中无全屏按钮。该现象与第 5 节同版本探针的 `availableDisplayModes=["inline"]` 一致，外壳只在宿主声明支持 `fullscreen` 时显示入口 |
| 对话正文工作台链接 | 已显示 | 截图显示可点击链接，独立点击结果未单独核对 |

## 8. Antigravity macOS · T04 只读预览复测

使用隔离的 SES 实例和合成测试稿。本次临时实例的 Streamable HTTP 地址为 `http://127.0.0.1:13173/mcp`，测试文档 ID 为 `1`。

1. 在 Antigravity 临时添加 MCP 服务 `ses_t04_preview`，填入上面的 HTTP 地址。新开会话，发送「请只调用一次 `ses_t04_preview` 的 `open_document_view`，参数 `documentId=1`，并展示卡片」。
2. 卡片出现后点击「查看只读预览」。卡片中应显示 `通过 App 专用工具读取 · 版本 0`，以及普通文本 `T04-ANTIGRAVITY-ONLY · <script>这是普通正文</script>`。
3. 记录按钮是否出现、是否有授权提示及预览结果。服务端核对本次连接是否来自 `antigravity-client`，以及点击是否发出 `tools/call(read_document_preview)`。

本地已在受限 Chromium 沙箱，用只声明工具代理的模拟宿主和真实 SES HTTP 服务跑通该路径。

**真实 Antigravity 复测通过。** 2026-12-24，macOS 27.2.1，本机安装的 Antigravity 版本为 `2.43.1`，SES 提交为 `d1dca89c`。日志记录 `antigravity-client` 声明 UI MIME，调用一次 `open_document_view` 并读取外壳。随后在 12:08:16 和 12:08:22 UTC 两次调用 `read_document_preview`，均收到 HTTP 200。截图确认卡片显示「通过 App 专用工具读取 · 版本 0」，合成正文中的 `<script>` 标签以原文显示。复查文档 API，修订号仍为 0。此次证据覆盖 HTTP 下的只读预览，授权提示和真实编辑器握手未在本次单独验证。

## 9. C · 编辑闭环验收步骤（T05～T08）

在已安装依赖的源码根目录执行 `pnpm build`。保存正在编辑的工作，退出占用 5173 的 SES，运行 `node scripts/mcp/test-edit-loop.mjs`。脚本在临时目录启动独立的 SQLite 测试库，只监听本机 5173 和 13183，端口被占用时退出。每次运行生成新库，**跨会话重开测试期间请保持同一个进程运行**。仅使用合成稿，勿导入真实资料。

1. 在 Antigravity 临时添加 Streamable HTTP 服务 `ses_edit_test`，地址为 `http://127.0.0.1:13183/mcp`。新开对话，发送「只调用 ses_edit_test 的 open_document_view 一次，参数 documentId=1、nodeId="p1"，展示卡片，不修改文档。」
2. 检查卡片显示「SES C 编辑闭环隔离测试稿」和「设备宜在室内使用。」。初次打开应保持版本 0。若仅显示文本、预览、授权提示或报错，记录原文和截图，单独报告降级结果。
3. 在卡片正文末尾追加「测试保存。」，点击「保存」。检查版本变为 1。打开工作台核对正文。切换会话再返回，检查旧卡片的最初版本、当前版本以及已保存的文字。
4. 选中「宜」，试一次取消，检查没有新消息。再选中并使用浮动按钮或右键入口，输入「只回复收到，不改文档」，确认一次。检查消息只有一条，引用包含 `p1`、当前版本和所选原文。若宿主拒绝发送，应保留可复制文本。结果未知时先核对对话，避免重复发送。
5. 可选验证同步。只在该测试库中要求 Agent 核对引用后将「宜」改成「应」，检查无本地修改时卡片收到新版本。若卡片处于只读预览，可在发送后保持可见，观察版本更新，或点「刷新预览」。
6. 验证草稿时修改「文件设置」但不保存，关闭再重开卡片。若宿主重建了 iframe 且仍使用同一存储分区，应出现草稿选择，服务端设置保持不变。宿主保留原 iframe 时只能验证草稿留在页面上。强制回收只能恢复已完成本地事务的修改。
7. 记录宿主和系统版本、截图、授权次数、是否能编辑和重开、发送结果。移除临时 MCP 配置，按 Ctrl+C 结束测试脚本。测试目录路径见启动日志。原工作版可随后重新启动。

**本地验证边界**　Chromium 模拟宿主连接真实 SES 测试库，覆盖资源代理和仅工具代理、打开零写入、编辑保存、强制回收后恢复、正常销毁、选区确认发送和超时进入预览。已分别检查 400、600、800 像素宽度，并在 800 像素下检查 125% 缩放。模拟宿主没有桌面客户端的完整权限和存储策略。实际宿主验收结果另记。

**用户反馈**　2026-12-25，用户报告上述功能测试没有问题，提出改善卡片外观并优先验证宿主原生引用。该反馈未分项确认所有可选场景。

## 10. T08.5 · 宿主原生引用与嵌入界面优化

这是 [#163 实施计划](https://github.com/funtasy2333/SEP/issues/163#issuecomment-7983272518) 在 T08 和 T09 之间新增的工作。按宿主分别记录独立探针结果与 SES 卡片验收结果。

- [x] 制作独立的 HTTP 探针，模拟宿主验证添加、替换、清除、未声明能力和请求被拒绝的路径。
- [x] 用真实 Antigravity 核对可见标签、替换、清除、手动发送及定位字段。
- [x] 根据实测选择宿主原生引用或卡片弹窗。验证单纯划选不发送，取消不留过期引用，确认一次不重复发，拒绝或失败时保留可复制材料。
- [x] 精简卡片标题栏和重复操作，将地址收进更多菜单。优化窄窗、深浅色、工具栏和选区浮动按钮。保留保存、冲突处理、版本信息、工作台入口及键盘操作。
- [x] 在 400、600、800 像素和 125% 缩放下回归，确认引用时正文不被推移。
- [x] 在真实 Antigravity 上复测新版 SES 卡片，核对文本中的节点与版本，并记录原生引用的显示效果。
- [x] 在 macOS Codex 实测原生标签、替换、清除及结构化数据传递，按 UI 宿主声明接入。
- [x] 在真实 Codex 上验证只读预览中的选区、原生标签和最终定位。
- [x] 在 macOS WorkBuddy 5.13.2 上验证编辑器授权、原生引用追加及探针字段回读。
- [ ] WorkBuddy 的内嵌编辑保存、重开和正式卡片发送后的字段回读需单独确认。
- [ ] Codex 的完整编辑器握手、编辑保存和卡片撤销需单独确认。

### 探测方法

在仓库根目录运行 `node spike/mcp-apps/probe.mjs --transport http --port 13185 --context`。该模式不需要启动 SES，不请求编辑器或读取用户文档。只提供 `ses_quote_probe`，点击卡片按钮才请求 `ui/update-model-context`。原生标签是否出现由宿主决定。

1. 在待测客户端添加临时 Streamable HTTP 服务 `ses_quote_test`，地址为 `http://127.0.0.1:13185/mcp`。在新对话中发送「只调用一次 ses_quote_test 的 ses_quote_probe，展示卡片，不调用其他工具」。
2. 依次点击「添加 A」「添加 B」「清除引用」。分别记录输入框是否出现引用标签、B 是否替换 A、清除后是否消失。若自动发出对话消息，立即停止并记录。
3. 再点击一次「添加 B」，手动发送「只读本次附加的 SES 引用，回复条文、核验码、anchor.nodeId 和 structuredCheck，缺项写未收到，不调用工具」。比对本次卡片的随机核验码、节点和结构码。建议截取卡片和输入框，不必提供其他会话内容。
4. 测试结束后移除临时服务，按 Ctrl+C 退出探针。复跑自动化测试使用 `node --test spike/mcp-apps/probe.test.mjs spike/mcp-apps/context.test.mjs`。

新版探针的核验码只放在文本中。A 的节点标识只放在结构化数据中。B 的文本末尾也带有定位 JSON，序列化后才将随机结构码 `structuredCheck` 加入结构化数据。B 同时读出核验码与结构码才证明两种数据均送达。接口成功响应不能证明可见、可撤销或模型可读。若没有可见标签或无法可靠取消，使用卡片内弹窗让用户明确确认发送，避免隐藏的上下文影响后续对话。

### Antigravity 原生引用探测结果（2026-12-25）

初版探针的 A 和 B 都仅在结构化数据中传递节点。用户实测确认，添加 B 后替换了 A，清除后标签消失。用户截图显示手动发送的消息带有 Attached context，模型复述了 B 的条文「设备应定期检查。」及六位核验码，回复中 nodeId 为「未收到」。本次截图未显示卡片端完整核验码，未单独核对其数值。该结果只适用于此次 Antigravity 测试。

据此，宿主自报 Antigravity 并声明 updateModelContext 时，卡片先核对文档身份与保存版本，再把可读摘要和包含完整 Quote 的 JSON 放进同一个文本块。操作只更新输入框附加内容，发送由用户完成。用户可在提示中撤销，或从「更多操作」移除引用。正文变化时请求清除旧引用。未验证的宿主使用弹窗确认，无法确认原生引用移除时保留可复制文本，避免自动重复发送。

本地 Chromium 模拟宿主已验证原生附件文本包含真实隔离稿的 uid、revision、anchor.nodeId 和选区，替换与清除不调用 ui/message。另一路弹窗经过确认发送一次，打开前后编辑器位置一致。真实宿主复测时，打开上述隔离测试稿并选中「宜」，点击「添加到对话」，然后手动发送「只根据本次 SES 引用中的 JSON，回复 selectedText、documentId、revision 和 anchor.nodeId。缺项写未收到，不调用工具，不修改文档」。核对当前版本与节点 p1。

### Antigravity 新版卡片复测通过（2026-12-25）

macOS，Streamable HTTP，SES 提交 `e389e592`。用户提供的截图显示，已发送消息上方的原生 Attached context 标签展示了测试稿标题、条款号 1 和选区「宜」，后续摘要折叠为省略号。模型回复的 `selectedText` 为「宜」、`documentId` 为 `1`、`revision` 为 `10`、`anchor.nodeId` 为 `p1`，四项均与预期一致。此前探针未读到的节点标识在新版引用中已可读取。

复测前后按同一 uid 只读核对隔离库，文档 1 的版本均为 10，正文中仅一个节点的标识为 `p1`，其文本包含「宜」。本次确认了 Antigravity 的原生引用显示及字段传递。

### Codex 原生引用探测通过（2026-12-25）

macOS，Codex Desktop `26.1218.51550`，Streamable HTTP。用户核对探针卡片，UI 的 `hostInfo.name` 为 `chatgpt`，`updateModelContext` 声明了 `text`、`structuredContent`、`image`、`resource` 和 `resourceLink`。服务端连接日志中的 `codex-mcp-client` 是 MCP 客户端名，不用于卡片选择引用方式。

用户确认添加 B 替换 A、清除后标签消失。再次添加 B 并手动发送后，截图显示原生「上下文」标签，模型回复「1.2 设备应定期检查。」、核验码 `774720`、节点 `p-392773` 和结构码 `s-597910`。三项随机值与卡片一致。该结果只覆盖本次独立探针和客户端，未验证清除后另发消息的模型上下文。

### SES 卡片引用行为

| UI 宿主及能力 | 点击「添加到对话」后的行为 |
| --- | --- |
| `chatgpt`，声明 `updateModelContext.text` 与 `structuredContent` | 文本内保留摘要和完整定位 JSON，另附相同的结构化 Quote，用户手动发送 |
| `Antigravity`，声明 `updateModelContext` | 沿用实测的摘要及文本内定位 JSON，用户手动发送 |
| 其余情况或原生请求明确被拒 | 弹窗核对选区、版本与定位。支持消息时确认后发送，否则提供复制文本 |

两条原生路径共用版本核验、替换、撤销和正文变动时的清除逻辑。无法确认旧引用已清除时，只提供复制并提示核对输入框。只读预览中保留系统右键菜单，选区需点击按钮才会附加。宿主名称与能力用于选择交互，不能证明客户端身份或区分具有相同声明的其他产品。

**Codex 卡片复现。** 使用第 9 节的隔离实例，在 Codex 临时添加 `ses_edit_test` 后新开会话，按第 1 步打开测试稿。先选「设备」，点击「添加到对话」并撤销，核对标签消失。再添加「设备」后改选「宜」并添加，确认只保留一个标签，期间无弹窗、无自动发送。手动发送「只读本次 SES 引用，回复 selectedText、documentId、revision 和 anchor.nodeId。缺项写未收到，不调用工具，不修改文档」。未编辑的新库预期依次得到「宜」、1、0、p1。若降级为预览，须单独记录。结束后移除临时配置并停止测试进程。

### Codex 新版卡片实测与预览回归（2026-12-25）

macOS，Streamable HTTP，SES 提交 `adef48d8`。用户截图显示卡片通过 MCP 资源显示只读预览，发送的消息带有「上下文」标签。模型回读 `selectedText=宜`、`documentId=1`、`revision=0`、`anchor.nodeId=p1`。隔离库复核仍为版本 0，节点 p1 的正文为「设备宜在室内使用。」。点击「重试编辑器」后用户报告连接超时。此次通过的是**预览原生引用**，不能据此认定 Codex 已支持完整编辑或已在正式卡片确认了撤销。

选中文字时，原来的引用按钮占用额外的文档流高度。Chromium 短稿回归中，卡片由 273 px 增至 310 px，清除选区后回缩。新版将引导、添加按钮和撤销提示放在等高的操作栏，长稿只滚动正文。连续相同的条款号仅在首段显示，分组首段的标题样式根据文本长度和标点估计，不改变选区原文及定位。

运行 `node packages/client/browser-tests/mcp-preview.mjs` 可用生成的外壳和合成数据复测。该测试主动设置禁止子框架的策略，验证对应提示，独立核对 735 px 短稿、400 px 深色长稿在选择、取消、添加、撤销前后的卡片高度、滚动距离和正文坐标。模拟条件不能用于推断真实宿主的拦截原因。

### Codex 预览防跳动复测通过，完整编辑器被宿主策略拦截（2026-12-25）

macOS，Codex Desktop `26.1218.51550`，SES 提交 `101088f4`，本机 Streamable HTTP。用户在新版卡片确认反复选择、取消文字已不再跳动，状态显示「宿主策略阻止嵌入编辑器」。该状态对应浏览器强制执行的 `frame-src` 违规事件，受阻来源与本次编辑器地址一致。隔离服务记录到 MCP 请求，未观察到内嵌编辑页请求或消费编辑票据的请求。复查测试稿仍为版本 0。

实读 `ui://ses/document-view`，返回的 `contents[0]._meta.ui.csp.frameDomains` 和 `connectDomains` 均含 `http://127.0.0.1:5173` 与 `http://localhost:5173`，本次编辑器使用前者。SES 已按 [OpenAI 对嵌套页面的声明方式](https://developers.openai.com/plugins/reference) 列出来源，客户端实际执行的策略仍阻止了本次嵌入。此结果限于该版本、传输和地址，无法断定是协议、域名、端口还是客户端对声明的处理造成的。

后续调整在观察到匹配的强制拦截时立即转到只读预览，提示从对话中的工作台链接编辑。仅报告的策略、其他来源的事件和已授权会话不触发切换。未收到明确拦截事件时仍按原有五秒期限等待握手。自动化验证覆盖立即切换，实机未单独计时。完整编辑器、保存重开不可标为 Codex 通过。

### WorkBuddy 桌面端自定义连接器（2026-12-25）

macOS，WorkBuddy 5.13.2，本机 Streamable HTTP。用户实测的三个合成卡片均完成握手并收到工具结果。三种声明分别是工具定义和结果都带 `_meta.ui.resourceUri`、只在工具定义中声明、只在定义中声明且指定 `visibility: ["model"]`。此版本可识别 SES 当前使用的第三种声明。服务日志记录了多个声明 UI 和 HTML 能力的会话，工具调用和卡片读取可以来自不同会话。

用提交 `c8c3dbe1` 打开隔离稿，用户确认只读预览和「在 SES 中打开」可用。三次尝试均成功加载编辑页并读取 `ses://view-session`，随后 `POST /api/mcp-view/consume` 返回 403，预览资源返回 200。与 Codex 的 `frame-src` 事件分开记录。跨会话读取静态卡片本身不说明票据无效。重启隔离服务后还观察到旧会话请求预览返回 404，此时工具调用已使用新会话。复测前应重连连接器并打开新卡片。

**编辑器授权。** 重新启动 WorkBuddy 后，工具、静态卡片、状态与票据读取均正常。三次票据兑换的诊断记录都显示缺少 `Origin`，同时 `Sec-Fetch-Site` 和 `Sec-Fetch-Mode` 均为 `same-origin`，且 `Referer` 与本机目标同源。旧接口强制要求 `Origin`，在消费票据前即返回 403。隔离库中一次来自 `executor-mcp` 的 AI 写入把「设备宜在室内使用。」改成「设备应在室内使用。」，版本升为 1。该记录不能证明内嵌编辑器可以保存。

新版仅在票据兑换接口缺少 `Origin` 时核对上述两项 Fetch Metadata、编辑器来源白名单与同源 Referer，保留回环地址、JSON、单次票据和文档身份校验。显式无效的 Origin 仍会被拒绝。开发代理只为此路由保留原 Host。Chromium 模拟缺少 Origin 的同源请求，兑换返回 200，编辑器显示正文，选区引用携带版本 1 和节点 `p1`。该模拟未执行写入。

**修复后实机复测。** 23:29:14，WorkBuddy Connector 会话读取卡片、文档状态和视图票据。服务端再次观察到请求缺少 Origin、两项 Fetch Metadata 均为同源且 Referer 与本机目标同源。此次兑换返回 200，随后文档读取返回 200 和 304。用户按「打开编辑器、选中『应』、添加到对话、检查原生标签」步骤反馈成功。隔离稿复核仍为版本 1。此次未要求发送正式卡片的引用，未单独验收手动编辑、保存或重开。

**全屏和引用。** 测试卡片的 `ui/initialize` 自报 WorkBuddy 5.13.2。请求全屏返回 `inline`，视口维持 752×300，因此只在该版本的内联模式隐藏入口。通过 `ui/update-model-context` 添加 A、B 后两个标签并存，清空请求返回成功后截图仍可见两个标签。单独发送 B 时，模型回复了条文、与标签一致的核验码、节点和仅存在于结构化数据中的检查码。卡片据此采用追加方式，保留用户手动发送，不提供自动替换或撤销。正文变化后应在 WorkBuddy 输入框中核对旧标签。

运行 `node packages/client/browser-tests/mcp-preview.mjs` 可在合成宿主中复测 750×294 和 320×240 的确认弹窗、校验提示、内容溢出和全屏往返。测试会保留内联高度限制并改变宿主视口，检查全屏状态下的可用高度。该测试不验证真实宿主是否接受切换请求。

## 11. 当前验收范围

2026-12-27 至 28 日，本地集成基线 `defed709`，版本字段 0.4.2。已发布的同版本 Preview ZIP 缺少新入口。旧版记录见第 1～10 节，不能替代当前构建的桌面复测。

### 可复现的本机检查

- 在安装依赖、Playwright Chromium 和构建所需工具后运行下列命令。启动时要求 5173、13183 端口空闲。脚本使用临时数据库和本机回环，结束时清理进程和测试目录。分别预占两个端口复测，均以 `EADDRINUSE` 退出，既有监听收到零请求。
- [服务端用例](../packages/server/src/mcp/view-e2e.spec.ts)和原有 MCP 端到端套件合计 12 项通过。先从同一个节点齐全的文档打开两次，核对一次 REST 手改和一次 MCP 写入，版本增量为 2，只有一条 AI 历史。关闭两个 SSE 流后订阅数回到基线。
- [Chromium 模拟宿主](../packages/client/browser-tests/mcp-app.mjs)在跨源沙箱中使用真实外壳、编辑器、HTTP、SSE 和 SQLite。400、600、800 px 均完成深色主题、全屏往返、「宜」改「应」后立即引用、取消再确认、基于已保存版本修改一次、检查客户端名和高亮、重开历史、制造冲突并确认重新加载。600 px 使用 App 工具代理。另验证禁止嵌套时只读预览、拒绝发送后复制、无代理时仅保留地址、服务重启后断流恢复、归档、删除和同 ID 同版本换库拒绝。确认发送只到本地测试宿主。首次引用弹窗出现后、AI 写入前，另经 REST 核对 uid、版本增量 1 和节点 p1 的完整正文「设备应在室内使用。」
- 已保存文档重开使用全新浏览器上下文。另用同一 Chromium 上下文验证本地草稿。只拦截第一张卡片的自动保存 PUT，失败后直接移除外层 iframe，不发送 teardown。重开显示草稿，点击恢复后才出现本地修改。观察 3.5 秒未产生 PUT，服务端版本不变。再次强制移除，另一个写入方更新服务端，重开显示「版本不一致」，无恢复按钮，正文保持远端内容。仅覆盖同一存储分区内已记录的正文草稿，未验证实际桌面宿主的存储保留策略。
- [Codex 后端探针](../spike/mcp-apps/codex.mjs)使用临时 HOME 和本地模拟响应。CLI 0.180.0-alpha.5.1、app-server 0.180.0 通过 stdio 和 HTTP 各自有、无 UI 声明的四组探针，HTML、JSON、私有元数据及 CSP 能透传，模型请求中无 App 专用探针。

```bash
pnpm build
pnpm --filter @ses/server test --runInBand --runTestsByPath src/mcp/view-e2e.spec.ts src/mcp/mcp-e2e.spec.ts
pnpm --filter @ses/client test:mcp-app
```

### 便携版与升级

macOS 27.2.1 arm64，Node 24.24.0，pnpm 10.33.0。2026-12-27 在含中文和空格的目录测试，PATH 移除全局 Node 和 pnpm。读取外壳（未压缩 UTF-8 共 183169 字节）后 3000、5173 仍空闲。重新打包的 `defed709` 在模拟升级锁期间可以发现，业务工具返回 `ses-upgrading`，未创建运行目录。移除测试锁后首次业务调用约 1.36 秒启动。断开 stdio 后 SES 常驻，文档保存、DOCX 导出和隔离快捷方式检查通过，退出后释放端口。未切断整机公网。

在 `0a33746f` 以校验过 SHA-256 的 macOS v0.4.1-preview 便携包为起点，经本地模拟更新源升级至测试包 9.9.11-preview。注入损坏入口的 9.9.12-preview 后回滚至 9.9.11，状态为 `rolled-back/done`。核对了 uid、revision 1、正文、一条历史、配置、快捷方式、入口和快照。测试版本未发布。本机只静态复核了 Windows v0.4.1 资产和执行器，未执行 Windows 原生新装、升级及失败回滚。原生 CI 的状态、覆盖范围和日志见 [PR #175 的检查记录](https://github.com/funtasy2333/SEP/pull/175/checks)。

### 第 6 节逐项证据

编号对应 [Issue #163](https://github.com/funtasy2333/SEP/issues/163) 第 6 节。下表记录测试覆盖，桌面授权和交互需要在下一节另行验收。

| 编号 | 验收点 | 证据与边界 |
| --- | --- | --- |
| 1 | 单卡片工作流 | [仅打开工具绑定 UI](../packages/server/src/mcp/view-resources.spec.ts)、[重复打开零写入](../packages/server/src/mcp/view-e2e.spec.ts)。实际 Agent 收尾次数待验。 |
| 2 | 发现不启动 | [预取、历史、无依赖发现](../scripts/mcp/discovery.test.cjs)，另见上方 macOS 端口记录。 |
| 3 | 历史版本 | [最初版本与当前版本、缺 uid 拒绝](../packages/client/src/mcp-app/shell.test.ts) |
| 4 | 能力协商 | [同一服务区分文本和 UI](../packages/server/src/mcp/view-snapshot.spec.ts) |
| 5 | 资源类型 | [HTML、MIME、大小及 CSP](../packages/server/src/mcp/view-resources.spec.ts)、[JSON 与工具代理](../packages/client/src/mcp-app/shell.test.ts) |
| 6 | 授权与超时 | [区分拒绝、离线及五秒超时](../packages/client/src/mcp-app/shell.test.ts)，实机授权待验。 |
| 7 | 回填与确认 | [选区和取消不发、确认至多一次](../packages/client/src/mcp-app/shell.test.ts)，原生交互见第 10 节历史记录。 |
| 8 | 文档身份 | [校验 uid 和归档](../packages/server/src/mcp/view-security.spec.ts)、[换库和删除](../packages/client/browser-tests/mcp-app.mjs) |
| 9 | 令牌隔离 | [票据重放与私有字段](../packages/server/src/mcp/view-security.spec.ts)、[链接和文本](../packages/server/src/mcp/view-result.spec.ts)、[离线快照](../packages/server/src/mcp/view-snapshot.spec.ts)。真实宿主日志未逐一审计。 |
| 10 | 握手与嵌入 | [错误窗口、来源和授权](../packages/client/src/mcp-embed/handshake.test.ts) |
| 11 | 地址及预览 | [自定义外链](../packages/server/src/mcp/view-result.spec.ts)、[不可信文本](../packages/client/src/mcp-app/preview.test.ts) |
| 12 | 命令边界 | [启动器固定脚本、忽略外部参数](../scripts/mcp/start.test.cjs) |
| 13 | 保存后引用 | [等待保存、再次输入或冲突时取消](../packages/client/src/views/EditorView.quote.test.ts) |
| 14 | 目标定位 | [重复文本与跨节点](../packages/client/src/mcp-embed/quote.test.ts)、[前言容器](../packages/client/src/views/EditorView.quote.test.ts) |
| 15 | 销毁恢复 | [正常销毁](../packages/client/src/mcp-app/shell.test.ts)、[模拟 IndexedDB 和模块重载的单元测试](../packages/client/src/mcp-embed/drafts.test.ts)、[Chromium 同一上下文强制移除与手动恢复](../packages/client/browser-tests/mcp-app.mjs) |
| 16 | 多卡片资源 | [隐藏停轮询](../packages/client/src/mcp-app/shell.test.ts)、[多流释放](../packages/server/src/mcp/view-e2e.spec.ts) |
| 17 | 显式启动 | [被动读不启动](../scripts/mcp/upstream.test.cjs)、[启动按钮条件](../packages/client/src/mcp-app/shell.test.ts) |
| 18 | 并发与取消 | [双进程只启动一次、取消不写入](../scripts/mcp/start.test.cjs) |
| 19 | 协议与身份 | [逐行 JSON](../scripts/mcp/discovery.test.cjs)、[真实客户端名](../packages/server/src/mcp/view-e2e.spec.ts) |
| 20 | 会话恢复 | [仅明确失效时重握手，响应丢失不重放](../scripts/mcp/upstream.test.cjs) |
| 21 | 发行与更新 | [包结构](../scripts/test_mcp_package.py)、[回滚](../scripts/test_apply_update.py)，原生 macOS 记录见上，本机未验 Windows。 |
| 22 | 高亮归因 | [三秒高亮](../packages/client/src/mcp-embed/highlight.test.ts)、[跳版不误标](../packages/client/src/views/EditorView.externalChange.test.ts) |
| 23 | 窄屏 | [三档宽度下的保存、引用和冲突处理](../packages/client/browser-tests/mcp-app.mjs)，仅模拟宿主。 |

### 桌面端 12 格矩阵

本次构建尚未在下列真实客户端中跑完流程。旧版 macOS HTTP 的 Codex 策略拦截、Antigravity 原生引用和 WorkBuddy 编辑页加载记录详见第 10 节。没有依据把任一格标为不适用。

| 宿主 | macOS stdio | macOS HTTP | Windows stdio | Windows HTTP |
| --- | --- | --- | --- | --- |
| Codex | 未测 | 未测 | 未测 | 未测 |
| Antigravity | 未测 | 未测 | 未测 | 未测 |
| WorkBuddy | 未测 | 未测 | 未测 | 未测 |

每格独立保存一份 ProbeRecord，记录日期、系统及宿主版本、SES 提交、传输、授权提示、成功路径、失败原因、复现步骤和脱敏截图。结果选「完整编辑」「只读预览」「文本链接」「不可用」，不适用时附平台依据。使用隔离目录和测试稿按下列顺序操作。

1. 停机时连接、枚举、预取、开历史。stdio 不应启动，HTTP 应提示断线。首次调用或手动启动时记录耗时、授权和窗口。
2. 新建文档，批量起草两条，打开第二条。检查单卡、标题、定位、链接。把「宜」改为「应」后立即引用，核对版本。取消一次，再确认一次。
3. 仅改目标句，检查客户端名、历史、SSE、高亮。另一窗口并发写入，检查冲突和保留副本路径。强制回收后打开草稿。内嵌冲突对话框没有工作台的「另存为副本」，须另验复制和恢复草稿另存 JSON 的可用性。
4. 分别拒绝嵌套、资源、消息和外链。切换主题、全屏、400/600/800 px。停机开旧卡片，核对资源读取未自启，重启后核对 uid。
5. 退出宿主后确认服务常驻，再用「退出SES」停服并核对进程与锁。

**发布边界**　仅报告已验证的本地功能。三款宿主完整编辑目标仍未完成，Windows 原生升级未在本机验证，不据此关闭 Issue。误启动、误读写、泄露、未经确认发送、重复写入、无提示丢草稿、HTTP 回归或无法回滚均阻止发布。发生异常按[接入文档](wp9-mcp-local-setup.md)保留草稿并回退。
