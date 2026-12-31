<p align="center">
  <img src="packages/client/src/assets/ses-logo.png" alt="SES Logo" width="360" />
</p>

# SES - 标准化文件编辑系统

**Standards Editor System** — 面向标准化组织的在线文档编辑系统，实现标准文件的高效、规范化编写和管理。

系统以 **GB/T 1.1—2020**《标准化工作导则》为编写和排版依据，提供所见即所得的编辑体验和结构化的文档管理能力；XML 导出、导入与版本快照已统一切换到 **GB/T 46687.2—2026**，方案见 [XML实施方案](docs/wp8-xml46687.md)。

现阶段聚焦内容编写、文档结构、格式检查、引用管理及第2部分XML交换。GB/T 46687.1—2025、GB/T 46687.3—2026暂作背景资料，不据此增加技术对象、属性、关系或可执行规则的语义建模任务；WP6/WP8范围不扩大。

---

## 功能特性

### 富文本编辑器

- 基于 Tiptap v3 / ProseMirror 的所见即所得 (WYSIWYG) 编辑器
- 针对标准文件定制的节点类型：章节、条款（含无题条）、术语定义、附录、注/示例、条文脚注、表注/表脚注、公式等
- Slash Command 快速插入内容要素
- 文档大纲面板，支持点击居中跳转与顶层拖拽排序
- 自动编号系统（章节、条款、图表、公式、注/示例、脚注、附录）
- 列项编号可选「继续前一列项编号」或「重新编号」：被段落或二级列项隔开的同一组列项接着编号（如 a）、b） 后接 c）），二级列项照常从 1）开始；编辑器、内部引用与 DOCX/PDF/HTML/XML 编号一致，见 [列项继续编号验收](docs/qa/2026-11-02-list-continuation.md)
- 数字与单位之间自动添加空格（依据 GB 3101—1993）
- 符号（行内公式）：正文、列项、注、示例、表格单元格、术语定义与公式「式中」里带上下标的量、变量符号用可视化公式编辑器（MathLive）输入（工具栏「符号」或 Ctrl/Cmd+Shift+M，选中带上下标的文字可直接转换；运算式请用「公式」单独成行），导出时与主公式同一引擎排版；「式中」按「符号 | 释义」条目编辑，旧的文字式中可一键转换，见 [Phase 7 行内公式](docs/phase7-inline-formula.md)
- 表格与横排排版：支持单元格合并/拆分、行列增删、限制在版心内的列宽拖拽（与 DOCX 排版对齐）、表注与按调用顺序自动编号的表脚注，支持横排表、横排图与横向附录；验收记录见 [脚注与表注验收](docs/footnotes-table-notes-validation.md)
- 长文档查找与文档管理：支持基于 CSS Custom Highlight API 的高性能全文查找（横向宽表自动滚动定位）；首页支持文档复制、只读归档保护与回收站恢复

### 文件设置与模板管理

- 编辑器内修改标准编号、中英文名称、ICS/CCS（支持分类列表选择）、类别、阶段及单位信息，支持 `[年]-[月]-[日]` 结构化发布/实施日期、代替标准、采标一致性程度和备案号等封面字段；新建与文件设置中，行业、地方、团体、企业标准显示固定前后缀，用户只填写名称片段，国家标准与指导性技术文件保持固定称谓
- 分组表单与实时信息摘要，支持保存、重置、未保存保护和窄屏布局
- 设置与封面导出同步，保留已编辑的前言和正文；验收记录见 [文件设置验收](docs/document-settings-validation.md)
- **模板中心与套用**：内置六类标准只读模板（国家、行业、地方、团体、企业标准及指导性技术文件），支持创建或从现有模板/文档派生组织自定义模板（可配置默认元信息、封面版式、正文骨架与 `{{titleCn}}` 等占位变量），并支持为已有文档套用或切换模板（保留已编辑的正文与前言）

### 内容与格式分离

- 编辑器内容以语义化的 ProseMirror 文档结构存储，前后端与 MCP 共用统一的同构中间表示（Authoring IR / Resolved IR）与编号解析器（Resolver）
- 支持 XML（GB/T 46687.2—2026）/ JSON / HTML 多种结构化标注格式导出；WP6 已将 JSON 渲染迁入 shared，补齐元数据、TBX、MathML、表图资源、文献及索引模型，见 [WP6 验收](docs/wp6-validation.md)
- 新信息完整保存在 JSON；尚未支持这些信息的 DOCX/HTML/PDF/XML 出口会按输出边界明确拒绝，避免内容丢失
- XML 仅提供 **GB/T 46687.2—2026** 导入与导出（纯 `.xml` 与含图片资源的 `.zip` 资源包），已完全切断 GB/T 37967 及项目早期自定义 XML（遇到旧格式将明确报错拒绝）

### 文档导出

- **SES 文档包**：导入与导出 `.ses` 文件，携带当前正文与文件设置，导出时可选包含「全部历史快照」或仅「最新稿」，格式与身份规则见 [SES 文档包格式](docs/ses-package-format.md)
- **DOCX 标准稿导出**：按 GB/T 1.1—2020 排版，生成章条结构、原生编号、奇偶分节、书眉页码、自适应目次（根据正文层级与字数自动调整）和 1 磅 DrawingML 终结线，支持图、表（跨页续表与重复表头）、主公式与行内公式（OMML）、条文脚注与表注/表脚注、横排节及六类标准封面，编辑器与服务端/MCP 产出一致；实施规格见 [WP7 DOCX 规格](docs/wp7-docx-delivery.md)
- **PDF 版式预览**：0.5.1 Preview 暂停 PDF 导出。
- DOCX 真实标准文稿交付验收已完成，详见 [WP7.6 最终验收记录](docs/wp7.6-final-acceptance.md)。
- 增删章条后请重新导出 DOCX，再用 Word 更新目次页码。正式交付前请核对续表、长脚注分页、横排页的条文脚注分隔线及封面素材。

### AI 共写（一体化插件、MCP 与批处理）

Agent 可以在 SES 中新建、读取、修改、套用模板、校验和导出文档，人可以在编辑器或对话内嵌视图里继续编辑同一份文档。

- **对话内嵌视图与选区引用**：支持 MCP Apps 的宿主调用 `open_document_view` 时可加载 `ui://ses/document-view` 卡片，经一次性会话票据握手进入内嵌编辑器（宿主保留本地存储时，重开卡片可恢复已记录的草稿），受宿主策略限制时自动降级为只读预览或工作台链接；编辑器内划选文字点击「添加到对话」可携带 `documentId`、`uid`、`revision` 与 `nodeId` 精确锚点（已适配 Antigravity、Codex、WorkBuddy 原生引用标签及通用确认弹窗）。
- **AI 修改追溯与高亮**：通过 `apply_operations` 提交的每批正文修改自动记为「AI 修改」，可查看该批差异并回退至修改前的正文快照。已打开的编辑器通过 SSE 同步内容，变更节点高亮约 3 秒。本地有未保存的输入时，编辑器会提示冲突。

#### 方式一：安装 SES 标准化专家一体化插件（推荐支持插件的宿主）

> **安装前检查**：SES 0.5.1 Preview 的三个安装包均已包含插件桥接所需的 `scripts/ses-mcp.cjs` 和配套脚本，启动成功后会自动记录安装目录以便插件定位。请先完整解压并启动一次 SES，再单独安装插件。若仍使用 0.4.2 Preview 发布包，请升级至 0.5.1 Preview，或按方式二通过 HTTP 直连。

仓库内置独立维护的一体化插件 [`plugins/ses-standard-expert`](plugins/ses-standard-expert/README.md)，原生支持 **Codex**、**Claude Code**、**Antigravity**、**WorkBuddy（CodeBuddy）** 与 **Open Agent Plugins v1.1.0** 五种宿主规范（可由 `pnpm plugin:package` 构建 6 种发行包）：

- 集成 **287 页可离线检索的标准化概念蒸馏库**（支持按需挂载外部本地标准原文目录与用户可写经验库）
- 内置 **专业工作流技能**（统一入口 `standard-expert`、标准起草 `standard-editor`、标准体系构建 `standard-system-construct`、技术审查 `standard-review`、经验沉淀 `standard-review-trainer`、文档格式审查 `doc-format-review`）与分层按需读取的 **`ses-editor` 编辑技能**
- 自动桥接单一 **`ses` MCP 服务**（离线快照发现不唤醒后端，首次业务调用按需启动，保留 MCP Apps 卡片能力）并提供 **`bin/ses-batch` CLI 批处理工具**（支持只读查询、批量校验、批量导出及带 `--dry-run` 与 `--state-file` 幂等重试的批量修改）

> macOS 和 Windows 用户可在任意安装目录运行新版 `启动SES.command` 或 `启动SES.cmd`，启动成功后插件即可定位该目录。使用旧版启动器时，插件可从 SES 快捷方式恢复安装路径。在 Codex、Claude Code、Antigravity 等自动加载插件 MCP 的宿主中启用一体化插件后，**请勿**再重复手动添加下方 `ses` MCP 配置。
>
> **WorkBuddy 安装说明**：实测当前 WorkBuddy 支持加载插件中的技能，但**不支持插件内置的 MCP**，需分两步安装：① 在 WorkBuddy 中进入 **「技能 → 套件 → 点击 `+` 号添加市场」**，输入 `https://github.com/funtasy2333/SEP` 并安装技能；② 按下方「方式二」独立安装 `ses` MCP（推荐使用下方通用提示词让 WorkBuddy 自动安装 stdio，或保持 Streamable HTTP 直连不变）。各宿主完整安装与迁移说明详见 [一体化插件说明](plugins/ses-standard-expert/README.md)。

#### 方式二：直接配置本地 `ses` MCP 服务

可在支持自定义本地 MCP 的 Codex、Claude Code、Antigravity、Gemini Desktop、WorkBuddy、豆包工作、千问办公等客户端中直接接入。每款客户端的配置格式与卡片能力可能不同。

##### 让 Agent 帮忙配置（通用提示词，适用于 WorkBuddy 等客户端）

直接发送下面这段通用提示词给客户端（兼容 macOS 与 Windows；若尚未运行过 0.5.1 Preview 启动器，可在末尾顺手附上本机 SES 目录的绝对路径）：

> 请在当前客户端独立配置名为 ses 的本地 MCP 服务，保留其他 MCP 服务和原有工具授权，只启用一种连接方式：
> 1. 优先确认本机 SES 安装目录：先检查 `~/.ses/last-install.json`（Windows 为 `%USERPROFILE%\.ses\last-install.json`）中的 `sesHome`，以及常见安装位置（macOS：`~/Applications/SES`、`/Applications/SES`；Windows：`%LOCALAPPDATA%\SES`、`%USERPROFILE%\SES`）；如仍未找到，再询问我本机 SES 的实际绝对路径（或直接读取我下面提供的路径）。
> 2. 若该目录下存在当前平台的 stdio 启动器（macOS 为 `ses-mcp.command`，Windows 为 `ses-mcp.cmd`），优先按 stdio 方式配置：
>    - macOS：`command` 填 `ses-mcp.command` 的绝对路径，`args` 为 `[]`；
>    - Windows：`command` 填 `C:\Windows\System32\cmd.exe`，`args` 为 `["/d", "/c", "<SES绝对路径>\ses-mcp.cmd"]`（整条路径作为单个参数传入，兼容空格与中文）。
> 3. 若当前安装目录没有 `ses-mcp` 入口（例如旧版 0.4.2 Preview），则改用 Streamable HTTP 直连 `http://127.0.0.1:3000/mcp`（`type` 为 `"http"`，并提醒我先手动启动 SES）。
> 4. 配置保存并重载连接后，调用只读工具 `list_documents` 验证（返回空列表也表示连接成功），把配置方式、实际路径和验证结果告诉我。

##### 推荐用 stdio 按需启动

请在同一台电脑上用同一用户运行 Agent 和 SES。完整解压后，在 SES 目录中找到对应的启动器，Windows 使用 `ses-mcp.cmd`，macOS 使用 `ses-mcp.command`。启动器依赖同目录下的 `scripts/`，请勿单独复制。每个 Agent 只配置一种连接，保留原有工具授权。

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

##### 备选用 Streamable HTTP 直连

先手动启动 SES，停机后也需手动恢复。支持以下配置格式的客户端可合并此条目。修改过 `PORT` 时换成实际端口。

```json
{
  "mcpServers": {
    "ses": { "type": "http", "url": "http://127.0.0.1:3000/mcp" }
  }
}
```

##### 验证与使用

重新连接后请 Agent 调用 `list_documents`，空列表也表示连接正常。可再要求「打开文档 1，附工作台链接，不改正文」。新版本通过 `open_document_view` 提供卡片或链接。内嵌编辑取决于宿主授权、嵌套页面和本地访问能力，受限时用只读预览或工作台链接。终端只验收文本和链接。

macOS HTTP 历史实测已验证部分宿主的卡片预览、编辑器加载和原生选区引用。Codex Desktop 在当时的宿主策略下只能预览和引用。Codex、Antigravity 和 WorkBuddy 在 macOS、Windows 上通过 stdio 和 HTTP 完成编辑、保存与重开的流程仍待逐项验证，详见[宿主实测记录](docs/issue-163-hosts.md)。

`export_document` 可写入本机允许目录，建议保留逐次确认。完整工具清单、权限与排障详见 [本地接入 MCP](docs/wp9-mcp-local-setup.md) 和 [WP9 人机共写方案](docs/wp9-ai-coauthoring.md)。

### 版本管理

- 手动版本快照保存与按阶段演进的版本编号
- 支持标准文件全生命周期 7 个阶段：工作草案 → 征求意见稿 → 送审讨论稿 → 送审稿 → 报批稿 → 公示稿 → 发布稿
- 区分版本来源（人工保存、AI 修改、导入），支持浏览历史、比较结构化差异及回退至指定正文快照

### 交叉引用与智能校验

- 交叉引用标记（章节、条款、表格、图片、公式、附录）：工具栏「交叉引用」插入对本文件内容的引用（如“见 5.2”），与引用其他文件（规范性引用文件、参考文献）严格区分
- 规范性引用文件与参考文献管理
- **本地智能质量检查**（Web Worker 异步执行，点击「检查文档」按需触发，不阻塞编辑）：
  - 章条结构检查：悬置段（术语章豁免）、标题层级、空章条/空标题、同级有无题一致性、无题条再分条、孤立单条
  - 引出语与正文提及：列项引出语、图表引出语及正文提及、附录主文提及
  - 术语与引用核查：术语在正文中至少使用 2 次（含标题、表题与附录统计，提供命中证据）、内部交叉引用完整性与规范性引用文件本地格式检查
  - 分级问题面板：支持错误/警告/建议分级、类别筛选、点击定位与行内标记，MCP `validate_document` 同步返回同源质量报告；验收说明见 [Phase 6 智能校验验收](docs/phase6-validation.md)

---

## 技术架构

```
SEP/
├── packages/
│   ├── client/              # 前端 - Vue 3 + Vite + Tiptap v3 + MCP Apps 外壳/内嵌视图
│   ├── server/              # 后端 - NestJS + TypeORM + SQLite + REST / MCP 服务
│   ├── shared/              # 同构核心 - IR、Resolver、DOCX/XML/HTML/JSON 渲染器与质量检查规则
│   └── io/                  # 同构输入输出与操作引擎 - DOCX 打包、OMML 公式转换、输出边界与节点级操作
├── plugins/
│   └── ses-standard-expert/ # 标准化专家一体化插件（5 种宿主规范、知识库、专业技能、MCP 桥接与批处理 CLI）
└── scripts/                 # 本地启动/升级脚本、MCP 按需启动器、插件打包校验与辅助调试脚本
```

- **前端**：Vue 3 + TypeScript + Vite，使用 Element Plus 组件库、Tiptap v3 编辑器、MathLive + KaTeX 公式编辑与渲染
- **后端**：NestJS + TypeORM + better-sqlite3，提供 REST API、SSE 变更推送与本地 MCP 服务（Streamable HTTP + `ses-mcp` stdio 按需启动器）
- **同构层**：`@ses/shared` 与 `@ses/io` 统一前后端及 MCP 的编号解析、多格式渲染、智能校验与乐观锁节点级文档操作
- **插件生态**：`ses-standard-expert` 原生适配 Codex、Claude Code、Antigravity、WorkBuddy 与 Open Agent Plugins v1.1.0，提供 `ses-batch` 批处理 CLI
- **Monorepo**：pnpm Workspace 管理多包结构，Vitest + Jest 自动化测试与跨平台 CI

---

## 安装与启动

### 下载使用（推荐）

当前已发布版本为 [SES 0.5.1 Preview](https://github.com/funtasy2333/SEP/releases/tag/v0.5.1-preview)。请根据操作系统下载对应压缩包，**完整解压到可写的本地目录后再启动，不要直接在压缩包内运行脚本**。

| 操作系统 | 下载 | 启动 | 退出 |
| -------- | ---- | ---- | ---- |
| Windows 10/11（64 位 x64，自包含） | [SES-0.5.1-preview-windows.zip](https://github.com/funtasy2333/SEP/releases/download/v0.5.1-preview/SES-0.5.1-preview-windows.zip) | 双击 `启动SES.cmd` | 双击 `退出SES.cmd` |
| macOS（Apple Silicon arm64，自包含） | [SES-0.5.1-preview-macos-arm64.zip](https://github.com/funtasy2333/SEP/releases/download/v0.5.1-preview/SES-0.5.1-preview-macos-arm64.zip) | 双击 `启动SES.command` | 双击 `退出SES.command` |
| macOS（通用源码包 / Intel） | [SES-0.5.1-preview-macos.zip](https://github.com/funtasy2333/SEP/releases/download/v0.5.1-preview/SES-0.5.1-preview-macos.zip) | 双击 `启动SES.command` | 双击 `退出SES.command` |

Windows x64 与 macOS Apple Silicon 自包含发布包已内置 Node.js 24.24.0、已构建前后端和生产依赖，**完整解压后即可离线启动，无需安装 Node.js、pnpm、Git 或 Python**。通用 macOS 源码包首次启动需联网安装依赖并构建。

三个 ZIP 包解压后都只有一个 `SES` 文件夹。手动更新前请退出 SES 并备份旧目录。若旧目录名带版本号，可先将其改为 `SES`，再将同平台、同类型的新包解压到它的上一级目录。选择合并文件夹并覆盖同名程序文件，保留 `packages/server/data/`。如果解压工具只提供整目录替换，请改用应用内升级，避免丢失文档。更名后可在「设置」中重建快捷方式。

#### Windows

1. 解压 Windows 压缩包，进入解压后的 SES 目录。
2. 双击 `启动SES.cmd`；启动成功后终端窗口会自动关闭，浏览器会自动打开编辑器，并在首次成功启动时自动创建桌面和开始菜单快捷方式 `SES`（若启动失败则保留终端窗口显示报错信息）。
3. 使用结束后，双击 `退出SES.cmd` 停止服务（成功退出后窗口自动关闭），或在网页右上角「设置」中点击「退出 SES」。

需要 Windows PowerShell 5.1 或更高版本（Windows 10/11 通常已自带）。若使用源码模式或切换到「每次提交」通道，脚本会按需在本目录 `.ses-tools/` 安装经过 SHA256 校验的便携版 Node.js 24.24.0 与 pnpm 10.33.0，优先尝试官方 HTTPS 来源，失败后自动重试中国大陆 npmmirror 镜像（不修改全局 npm 源）。

#### macOS

- **Apple Silicon（M 系列，推荐）**：下载 `SES-0.5.1-preview-macos-arm64.zip`，解压后在 Finder 中双击 `启动SES.command` 即可离线启动；启动成功后窗口会自动关闭，并在首次成功启动时自动在桌面与 `~/Applications` 创建 `SES.app` 快捷方式（失败时保留窗口提示）。使用结束后双击 `退出SES.command` 或在网页「设置」中点击「退出 SES」。
- **Intel Mac / 通用源码包**：需先安装 [Node.js 24.24.0（macOS 安装包）](https://nodejs.org/dist/v24.24.0/node-v24.24.0.pkg) 与 `npm install -g pnpm@10.33.0`，再下载解压 `SES-0.5.1-preview-macos.zip` 并双击 `启动SES.command`（首次启动将联网安装依赖并构建）。

如果提示脚本没有执行权限，请在终端进入解压后的 SES 目录执行以下命令，再双击启动：

```bash
chmod +x 启动SES.command 退出SES.command scripts/ses-local.sh scripts/ses-desktop.sh
if [ -f ses-mcp.command ]; then chmod +x ses-mcp.command; fi
```

macOS 源码包沿用原有依赖来源配置，不包含 Windows 的自动镜像切换逻辑。

### 访问、退出与数据保存

启动成功后访问 [http://localhost:5173/](http://localhost:5173/)；Windows 启动脚本会打开 [http://127.0.0.1:5173/](http://127.0.0.1:5173/)。后端 API 使用端口 `3000`，默认只监听本机 `127.0.0.1`。

其他设备通过浏览器访问时，需要手动启动双向 HTTPS 的局域网服务，并为每位使用者配置客户端证书与读写权限。单机桌面启动器和 MCP 使用本机回环模式。配置和迁移步骤见 [局域网访问](ENVIRONMENT.md#局域网访问)。

可在网页右上角「设置」中随时重新创建桌面与开始菜单/应用程序快捷方式，或开关「开机后台自启」（登录系统后静默在后台启动 SES 服务，无需管理员权限）。

关闭启动脚本窗口后，SES 会继续在后台运行；请使用对应的退出脚本停止服务。**关闭网页同样不会退出 SES**，需要使用退出脚本，或在网页「设置 → 升级 / 退出」中点击「退出 SES」。重复启动会复用这套脚本已启动的服务，退出脚本只停止其登记的 SES 进程，保留文档数据。

| 内容 | 保存位置（相对于 SES 目录） |
| ---- | ------------------------- |
| 文档数据库 | `packages/server/data/ses.db` |
| 启动前的数据库备份 | `output/startup-backups/`（默认保留最近 10 份） |
| 应用内升级前的数据库备份 | `output/upgrade-backups/`（默认保留最近 5 份） |
| 服务日志 | `.ses-run/` |
| 升级日志与结果 | `.ses-run/upgrade.log`、`.ses-run/upgrade-status.json` |
| 升级临时文件 | `.ses-update/`（升级结束后自动清理，可忽略） |
| Windows 本地 Node.js 与 pnpm | `.ses-tools/` |

启动脚本只在源码、依赖或 Node 版本变化时重新构建后端（需要强制重建可设置 `SES_FORCE_BUILD=1`），并在启动后端前按需备份已有数据库（自上次备份后未变化则跳过，最多保留最近 10 份，可通过 `SES_STARTUP_BACKUP_KEEP` 调整）。手动升级或移动 SES 前，请先退出服务并备份原目录，避免丢失文档。

### 升级

**应用内升级（推荐）**：在网页「设置 → 升级 / 退出」中检查并安装新版本，无需手动下载或复制文件。有两个通道：

| 通道 | 来源 | 说明 |
| ---- | ---- | ---- |
| 稳定版 | GitHub Release | 正式发布的预览版本，默认通道 |
| 每次提交 | main 分支最新提交 | 可能不稳定，仅建议想尽早试用新功能时选择 |

升级过程由 SES 自动完成：停止服务 → 备份数据库到 `output/upgrade-backups/`（默认保留最近 5 份，可通过 `SES_UPGRADE_BACKUP_KEEP` 调整） → 解压并替换程序文件 → 重新启动（必要时补装依赖并重新构建，需要联网）。新版本无法启动时，会自动恢复升级前的程序文件和数据库，并重新启动原版本；结果和原因会显示在设置页，详细日志在 `.ses-run/upgrade.log`。升级只替换程序源码，不会改动文档数据（`packages/server/data/`）、`node_modules`、`.ses-tools/`、`output/` 和 `.env`。

- 不支持降级：只能升级到比当前更新的版本，旧版本无法读取新版本改过的数据库结构。
- 应用内升级与「退出 SES」仅在通过启动脚本启动的 SES 上可用；用 `pnpm dev` 启动的开发服务不提供。
- 升级前请退出使用 SES 启动器的 MCP 客户端。升级期间请不要手动运行启动或退出脚本。Windows 启动器会拒绝新连接，请在升级或回滚结束后重新连接。

**从 0.1.1 及更早版本升级**：这些版本不含应用内升级，需要手动升级一次：先双击退出脚本停止旧版本，把旧目录中的 `packages/server/data/ses.db` 复制到新版本目录的同一位置后再启动。升级前请备份整个旧目录。完成后，之后的版本即可在应用内升级。

如提示端口 `3000` 或 `5173` 被占用，请先退出占用端口的程序。如已通过 `pnpm dev` 启动，请先在原终端按 Ctrl+C 停止，再使用双击启动脚本。

### 从源码开发

需要自行安装 Git、Node.js 和 pnpm。推荐使用 Node.js **24.24.0** 与 pnpm **10.33.0**；项目最低 Node.js 版本为 20.19.0，使用 Node.js 22 时需至少 22.12.0，pnpm 至少 9.0。Windows 上克隆仓库时建议加上 `-c core.autocrlf=false`，避免测试夹具换行符被转换。

```bash
# 克隆项目（Windows 建议用 git clone -c core.autocrlf=false https://github.com/funtasy2333/SEP.git）
git clone https://github.com/funtasy2333/SEP.git
cd SEP

# 按锁文件安装依赖
pnpm install --frozen-lockfile

# 启动前端和后端开发服务
pnpm dev
```

启动后访问 [http://localhost:5173/](http://localhost:5173/)。开发服务在前台运行，按 Ctrl+C 停止。也可以分别启动前后端：

```bash
pnpm dev:client   # 仅前端
pnpm dev:server   # 仅后端
```

构建项目与插件发行包（插件校验与打包需 Python 3）：

```bash
pnpm build            # 构建所有工作区包
pnpm plugin:sync-codex # 插件源码改动后同步 Codex 市场目录
pnpm plugin:check     # 校验 ses-standard-expert 一体化插件清单与同步状态
pnpm plugin:package   # 输出 6 种宿主插件发行包到 release/plugin/
```

双击启动脚本采用构建后的后端代码。修改后端代码后，需要先退出服务再重新启动。Vite 开发服务仅供本机访问。

---

## 开源项目致谢

本项目的开发依赖于以下优秀的开源项目：

### 前端

| 项目 | 说明 |
| ---- | ---- |
| [Vue 3](https://github.com/vuejs/core) | 渐进式 JavaScript 框架 |
| [Vite](https://github.com/vitejs/vite) | 下一代前端构建工具 |
| [Tiptap](https://github.com/ueberdosis/tiptap) | 基于 ProseMirror 的无头富文本编辑器框架 |
| [ProseMirror](https://github.com/ProseMirror/prosemirror) | 底层富文本编辑器工具包 |
| [Element Plus](https://github.com/element-plus/element-plus) | Vue 3 UI 组件库 |
| [Pinia](https://github.com/vuejs/pinia) | Vue 状态管理库 |
| [Vue Router](https://github.com/vuejs/router) | Vue 官方路由库 |
| [JSZip](https://github.com/Stuk/jszip) | JavaScript ZIP 压缩/解压库 |
| [KaTeX](https://github.com/KaTeX/KaTeX) | 快速的数学公式排版库 |
| [MathLive](https://github.com/arnog/mathlive) | 可视化数学公式输入组件 |
| [mathml2omml](https://github.com/fiduswriter/mathml2omml) | KaTeX MathML 转 Word OMML；LGPL-3.0-or-later，按需动态加载 |
| [@modelcontextprotocol/ext-apps](https://github.com/modelcontextprotocol/ext-apps) | MCP Apps 内嵌视图协议与通信扩展 |
| [Axios](https://github.com/axios/axios) | HTTP 客户端 |
| [diff](https://github.com/kpdecker/jsdiff) | JavaScript 文本差异比对库 |

### 后端与协议

| 项目 | 说明 |
| ---- | ---- |
| [NestJS](https://github.com/nestjs/nest) | 渐进式 Node.js 服务端框架 |
| [TypeORM](https://github.com/typeorm/typeorm) | TypeScript ORM 框架 |
| [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) | 高性能 SQLite3 驱动 |
| [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) | Model Context Protocol 官方 TypeScript SDK |
| [Zod](https://github.com/colinhacks/zod) | TypeScript 优先的模式声明与运行时校验库 |

### 工具链

| 项目 | 说明 |
| ---- | ---- |
| [TypeScript](https://github.com/microsoft/TypeScript) | JavaScript 的超集，提供静态类型 |
| [pnpm](https://github.com/pnpm/pnpm) | 快速、节省磁盘空间的包管理器 |
| [Vitest](https://github.com/vitest-dev/vitest) | 基于 Vite 的前端与同构包单元测试框架 |
| [Jest](https://github.com/jestjs/jest) | JavaScript / NestJS 服务端测试框架 |
| [ESLint](https://github.com/eslint/eslint) | JavaScript/TypeScript 代码检查工具 |
| [Prettier](https://github.com/prettier/prettier) | 代码格式化工具 |

### 可选依赖

| 项目 | 说明 |
| ---- | ---- |
| [Poppler](https://poppler.freedesktop.org/) | PDF 版式预览的页码定位与页数检查 |

---

## 许可证

本项目采用 [Apache License 2.0](LICENSE) 许可证。

Copyright 2026 funtasy2333

第三方依赖各自遵循其原有许可证。
