# #163 · 宿主实测记录（Codex & Antigravity）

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

**结论**　Antigravity Desktop 2.43.0 在 **stdio** 与 **Streamable HTTP** 两种传输下均支持 MCP Apps（`io.modelcontextprotocol/ui` / `text/html;profile=mcp-app`）自动渲染、隔离沙箱 iframe 握手、隐藏并免确认调用 `app-only` 工具，且工具调用等待时长均实测通过 65 秒。同时发现两个关键约束：① `hostCapabilities` 不含 `resources`（动态状态/预览需优先通过 `serverTools` 或 `app-only` 工具获取）；② HTTP 服务端重启导致原会话返回 404 / `-32001` 时，宿主未自动重新 `initialize` 恢复会话（印证 T11 本地启动器重握手的必要性）。对话卡片内的交互按钮与真实 SES 5173 隔离写入仍待人工实测。

### 5.1 实测结果对照表

> 为避让本机运行中的真实 SES（`3000`/`5173`）与另一 worktree 占用的 `3100`，本次隔离测试使用临时插件目录注册 `probe_stdio`（不绑端口）与 `probe_http`（`http://127.0.0.1:3101/mcp` + 隔离合成靶场 `15173`），测试完成后清理临时插件与探针进程。全程未使用真实文档正文或令牌。

| 验证项 | stdio | Streamable HTTP | 实测证据 / 备注 |
| --- | --- | --- | --- |
| 插件自动发现与接入 | 通过 | 通过 | 插件 `mcp_config.json` 原生支持 `command/args`（stdio）与 `url`（HTTP） |
| 发现阶段零副作用（`starts == 0`） | 通过 | 通过 | 仅触发 `initialize` 与 `tools/list`，未提前调用 `resources/read` |
| `initialize` 声明 UI 扩展与 MIME | 是 | 是 | `clientInfo={"name":"antigravity-client","version":"v1.0.0"}`，声明 `io.modelcontextprotocol/ui: {"mimeTypes":["text/html;profile=mcp-app"]}` 与 `com.google.antigravity/ui`（`entrypoints: ["aux_pane","global","file"]`, `tabKeys: ["resourceUri"]`） |
| `probe_open_view` 自动拉取并渲染外壳 | 通过 | 通过 | 自动调用 `resources/read` 拉取 `ui://probe/app.html`（`text/html;profile=mcp-app`） |
| `ui/initialize` 握手与 `hostInfo` | 通过 | 通过 | `hostInfo.name="Antigravity"`，每次挂载获得独立 `https://<随机子域>.scf.usercontent.goog` 沙箱源 |
| `hostCapabilities` 上报内容 | 已记录 | 已记录 | 仅含 `openLinks`、`message`、`serverTools`、`updateModelContext`；**不含 `resources`** |
| `app-only` 工具对模型隐藏 | 通过 | 通过 | `visibility: ["app"]` 的工具未出现在本会话模型工具清单中 |
| iframe 通过 `serverTools` 调用 `app-only` 工具 | 通过 | 通过 | 未弹出人工授权提示，成功调用 `probe_record_event` 上报脱敏记录 |
| `ui/resource-teardown` 关闭/重挂载回调 | 未触发 | 未触发 | 同一会话内 `ui/initialize` 触发 2 次（且 origin 更换），探针未收到 `ui/resource-teardown` |
| 模拟延迟 65 秒（`probe_delay(65000)`） | 通过（`1m5s`） | 通过（`1m5s`） | 返回 `{"delayedMs":65000,"starts":0}`；仅验证下界 ≥65s，未测最大超时上限 |
| HTTP 服务端重启后自动重建会话 | 不适用 | 拒绝（未自动恢复） | 原 session 返回 404/`-32001` 后报 `standalone SSE stream: failed to connect (session ID: <redacted>): session not found`，新实例收到 0 次 `initialize` |
| `resources/read` 代理（`ses://probe/*`） | 未测 | 未测 | 待卡片内人工点击验证（另注意 `hostCapabilities` 不含 `resources`） |
| `ui/message`（取消 0 次 / 确认发送 / 只填不发） | 未测 | 未测 | 待专门测试对话中人工点击验证 |
| `ui/update-model-context` 上下文胶囊 | 未测 | 未测 | 待卡片内人工点击验证 |
| `ui/request-display-mode("fullscreen")` | 未测 | 未测 | 待卡片内人工点击验证 |
| `ui/open-link`（`localhost` / `127.0.0.1`） | 未测 | 未测 | 待卡片内人工点击验证 |
| 双地址嵌套（`localhost` / `127.0.0.1`）与同源 GET/PUT/SSE | 未测 | 未测 | 待卡片内人工点击（或后续在新会话用 `autoProbe` 触发）验证 |
| 撤销（`Cmd+Z`）、右键菜单、剪贴板复制 | 未测 | 未测 | 待合成靶场及真实 5173 隔离库人工实测 |
| Windows Antigravity | 未测 | 未测 | 本次仅测 macOS 27.2.1 |

脱敏原始记录见 [antigravity-macos.jsonl](../spike/mcp-apps/antigravity-macos.jsonl)。

### 5.2 对后续任务（T03–T11）的实测启发

1. **动态数据通道**：Antigravity 的 `hostCapabilities` 不提供 `resources`，会话票据与只读预览建议优先通过 `app-only` 工具（`serverTools`）按需取得，实测 iframe 可直接调用且对模型不可见。
2. **草稿与保存**：每次重新挂载都会分配新的 `https://<随机子域>.scf.usercontent.goog` 源且未观察到 `ui/resource-teardown`，不能依赖 teardown 回调或 iframe `localStorage` 持久化；编辑器状态与草稿恢复需靠服务端或嵌套同源页面主动落盘。
3. **HTTP 重启恢复**：Antigravity 2.43.0 在服务端重启导致旧 `mcp-session-id` 失效时不会自动重新 `initialize`；T11 本地 `ses-mcp` stdio 启动器在收到 404/`-32001` 时代理重建会话非常关键。
4. **首轮冷启动等待**：`stdio` 与 `HTTP` 均通过 65 秒单次工具等待，便携版 60 秒冷启动目标在该等待下界内可行；源码版 300 秒上限仍待后续专项验证。
