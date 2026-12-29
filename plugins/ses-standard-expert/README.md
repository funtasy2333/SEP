# SES 标准化专家一体化插件（`ses-standard-expert`）

在 SEP 仓库内独立维护、独立发版的一体化插件。安装一次即可获得：
- **标准化专业知识**（287 页可离线检索的概念蒸馏库 + 可配置外部本地原文库）
- **专业工作流技能**（统一入口 `standard-expert`、标准起草 `standard-editor`、标准体系构建 `standard-system-construct`、技术审查 `standard-review`、经验沉淀 `standard-review-trainer`、文档格式审查 `doc-format-review`）
- **SES 文档编辑技能与按需分层参考**（`ses-editor`）
- **单一 `ses` MCP 服务桥接**（工具发现不启动 SES，首次业务调用按需启动，保留 MCP Apps 卡片能力）
- **CLI 批处理工具**（`bin/ses-batch`，经 HTTP MCP 服务层读写，支持预览与幂等重试）

> 兼容的 SES 本体版本见 [compatibility.json](compatibility.json)（当前：`>= 0.4.2` 且 `< 0.6.0`）。

## 支持的宿主与发行包

| 宿主 | 发行包 | 核心清单 |
| --- | --- | --- |
| 通用多宿主源包 | `ses-standard-expert-<ver>-universal.zip` | 含 5 种清单，供开发与分发使用 |
| Codex | `ses-standard-expert-<ver>-codex.zip` | `.codex-plugin/plugin.json` + `.codex-plugin/mcp.json` |
| Claude Code | `ses-standard-expert-<ver>-claude-code.zip` | `.claude-plugin/plugin.json` + `.claude-plugin/mcp.json` |
| Antigravity | `ses-standard-expert-<ver>-antigravity.zip` | `plugin.json` + `mcp_config.json` + `rules/AGENTS.md` |
| WorkBuddy（CodeBuddy） | `ses-standard-expert-<ver>-workbuddy.zip` | `.codebuddy-plugin/plugin.json` + `.codebuddy-plugin/mcp.json` + 根目录 `.mcp.json`（WorkBuddy 当前仅加载技能，MCP 需独立配置） |
| Open Agent Plugins v1.1.0 | `ses-standard-expert-<ver>-agent-plugin.zip` | 闭集 `plugin.json` + `mcp.json` |

请优先使用对应宿主的专用包。每个宿主只需启用一个名为 `ses` 的 MCP 服务。插件桥接需要宿主能通过 PATH 调用 Node.js（建议 20.19 或更新版本）。

## 安装、升级、停用与卸载

### Codex
- 将 `https://github.com/funtasy2333/SEP.git` 添加为插件市场，刷新市场并安装 `ses-standard-expert`。也可以解压 `codex` 专用包，将解压出的插件目录添加为本地市场。
- 仓库的 `.agents/plugins/marketplace.json` 指向独立目录 `plugins/ses-standard-expert-codex`。只支持 Agent Plugins 1.0.0 的 Codex 会优先解析根级 `plugin.json`，请勿直接导入含 1.1.0 清单的通用源包。
- 停用/卸载在 Codex 插件管理中操作；升级后刷新插件列表即可。

### Claude Code
- 使用仓库市场文件 `.claude-plugin/marketplace.json`：
  ```bash
  claude plugin marketplace add <SEP仓库路径或URL>
  claude plugin install ses-standard-expert@ses-plugin-marketplace
  ```
- 停用/卸载：`claude plugin disable` / `claude plugin uninstall ses-standard-expert@ses-plugin-marketplace`。

### Antigravity

以下方式任选一种。使用 Antigravity CLI 1.6.4 时，安装命令接受仓库地址或插件目录。ZIP 可以直接校验，安装前需要解压。

- 从 GitHub 安装，运行 `agy plugin install https://github.com/funtasy2333/SEP`。
- 从专用 ZIP 安装，解压后在上级目录运行 `agy plugin install ./ses-standard-expert`。
- 手动安装，将专用 ZIP 直接解压到 `~/.gemini/config/plugins/`。确认清单位于 `~/.gemini/config/plugins/ses-standard-expert/plugin.json`，避免出现两层同名目录。

运行 `agy plugin list --json`，确认插件已启用，包含 7 个技能、1 条规则和 1 个 `ses` 服务。重新加载宿主后调用 `list_documents` 验证实际连接。

### WorkBuddy（CodeBuddy）
实测当前 WorkBuddy **支持加载插件中的技能，但不会自动加载插件内置的 MCP 配置**，请按两步完成接入：

1. **安装技能套件**：在 WorkBuddy 中进入 **「技能 → 套件 → 点击 `+` 号添加市场」**，输入 `https://github.com/funtasy2333/SEP`，安装 `ses-standard-expert` 技能套件（CodeBuddy 亦可通过 `.codebuddy-plugin/marketplace.json` 或解压 `workbuddy` 包导入）。
2. **独立安装 `ses` MCP 服务（二选一）**：
   - **方式 A：让 WorkBuddy 自动安装（推荐，优先配置 stdio 按需启动）**
     直接将下方通用提示词发给 WorkBuddy（兼容 macOS 与 Windows，如未运行过 0.5.1 Preview 启动器，可在末尾顺手附上本机 SES 绝对路径）：

     > 请在当前 WorkBuddy 中独立配置名为 ses 的本地 MCP 服务，保留其他 MCP 服务和原有工具授权，只启用一种连接方式：
     > 1. 优先确认本机 SES 安装目录：先检查 `~/.ses/last-install.json`（Windows 为 `%USERPROFILE%\.ses\last-install.json`）中的 `sesHome`，以及常见安装位置（macOS：`~/Applications/SES`、`/Applications/SES`；Windows：`%LOCALAPPDATA%\SES`、`%USERPROFILE%\SES`）；如仍未找到，再询问我本机 SES 的实际绝对路径（或直接读取我下面提供的路径）。
     > 2. 若该目录下存在当前平台的 stdio 启动器（macOS 为 `ses-mcp.command`，Windows 为 `ses-mcp.cmd`），优先按 stdio 方式配置：
     >    - macOS：`command` 填 `ses-mcp.command` 的绝对路径，`args` 为 `[]`；
     >    - Windows：`command` 填 `C:\Windows\System32\cmd.exe`，`args` 为 `["/d", "/c", "<SES绝对路径>\ses-mcp.cmd"]`（整条路径作为单个参数传入，兼容空格与中文）。
     > 3. 若当前安装目录没有 `ses-mcp` 入口（例如旧版 0.4.2 Preview），则改用 Streamable HTTP 直连 `http://127.0.0.1:3000/mcp`（`type` 为 `"http"`，并提醒我先手动启动 SES）。
     > 4. 配置保存并重载连接后，调用只读工具 `list_documents` 验证（返回空列表也表示连接成功），把配置方式、实际路径和验证结果告诉我。

   - **方式 B：Streamable HTTP 直连（连接方式不变）**
     先手动启动 SES，再在 WorkBuddy MCP 设置中合并以下条目（修改过 `PORT` 时替换端口），重载后调用 `list_documents` 验证：
     ```json
     {
       "mcpServers": {
         "ses": { "type": "http", "url": "http://127.0.0.1:3000/mcp" }
       }
     }
     ```

> 插件包内仍保留 `.codebuddy-plugin/mcp.json` 与根目录 `.mcp.json` 以兼容 CodeBuddy 及后续支持插件 MCP 的宿主版本。若宿主本身已自动加载插件中的 `ses` MCP，请勿再重复配置同名独立服务；离线快照也能列出工具，务必以 `list_documents` 实际调用结果为准。

### Open Agent Plugins v1.1.0 兼容宿主
- 直接加载 `agent-plugin` 包根目录的 `plugin.json` 与 `mcp.json`。

> **数据保留承诺**：停用、升级或卸载本插件**不会**删除您的 SES 文档、SQLite 数据库、`~/.ses/plugin-config.json`、外部本地知识目录或用户经验库。

## 定位本地 SES 与知识目录配置

### 1. 本地 SES 定位优先级（macOS / Windows）
1. 环境变量 `SES_HOME`
2. 配置文件 `~/.ses/plugin-config.json`（Windows：`%USERPROFILE%\.ses\plugin-config.json`）的 `sesHome`
3. macOS 和 Windows 启动器最近一次成功启动的目录，记录在 `~/.ses/last-install.json`。移动安装位置后，在新位置运行一次 `启动SES.command` 或 `启动SES.cmd` 并重载插件。
4. SES 创建的快捷方式。macOS 依次读取 `~/Applications`、桌面、`/Applications` 下的 `SES.app/Contents/Resources/ses-root.txt`。Windows 从开始菜单、桌面和启动文件夹中读取 `SES.lnk` 的工作目录并核对启动参数。插件不会运行快捷方式。
5. 插件所在的 SEP 源码仓库。仓库需有本地依赖、运行时或启动记录。自动定位跳过宿主市场缓存。
6. 默认安装目录：
   - macOS：`~/Applications/SES`、`/Applications/SES`、`~/SES`
   - Windows：`%LOCALAPPDATA%\SES`、`%USERPROFILE%\SES`、`%ProgramFiles%\SES`

手动路径有误时会直接报错。失效的自动记录会跳过。0.5.1-preview 及更新版本的启动器已支持自动登记；原版 0.5.0-preview 启动器没有登记功能，已有快捷方式仍可使用。若快捷方式也失效，或想固定某个安装，请在插件目录运行下方命令，将示例路径换成自己信任的 SES 根目录。

```powershell
node scripts/ses-locate.cjs --set-home "C:/应用/我的 SES"
```

命令会验证入口和版本，再更新用户配置中的 `sesHome`，并保留知识目录等其他字段。若已设置 `SES_HOME`，请直接修改该环境变量。要恢复自动定位，请取消环境变量并移除配置中的 `sesHome`。

路径含空格、中文或括号均原生支持（全程使用参数数组，不经过 shell 字符串拼接）。可用以下命令自检：

```bash
node scripts/ses-locate.cjs --json
```

本体缺失或版本不匹配时，插件仍可正常完成标准化知识问答与 MCP 离线发现；业务工具调用将返回结构化 `503`（`ses-not-found` / `ses-version-mismatch`）并给出配置指引。

### 2. 外部知识目录与用户可写经验库
公开仓库和发行包**不包含**受版权/再分发限制的标准原文与书籍 OCR（`wiki/raw/`）。在 `~/.ses/plugin-config.json` 中按需配置：

```json
{
  "sesHome": "/Applications/SES",
  "knowledgeDir": "/path/to/my-local-standards-raw",
  "userKnowledgeDir": "/path/to/my-expert-knowledge"
}
```

亦可通过环境变量 `SES_KNOWLEDGE_DIR`、`SES_USER_KNOWLEDGE_DIR` 覆盖。未配置 `knowledgeDir` 或缺少目标原文时，插件会明确提示“依据不足 / 未核对原文”。可用以下命令检查或初始化：

```bash
node scripts/ses-knowledge.cjs status
node scripts/ses-knowledge.cjs init-user-dir
```

## 从旧版独立插件 / 手动 MCP 配置迁移与回退

运行只读迁移检测工具：

```bash
node scripts/ses-migrate-check.cjs --format markdown
```

如检测到已安装的独立 `standard-expert` 插件或手动注册的 `ses` MCP 条目：
1. 启用 `ses-standard-expert` 后，停用/卸载旧版 `standard-expert` 插件（避免技能重复触发）；
2. 在自动加载插件 MCP 的宿主中，移除或注释手动配置中的 `ses` MCP 条目（避免注册两个 SES 服务）；WorkBuddy 当前不加载插件内 MCP，请保留独立的 `ses` MCP 配置。
3. **回退方式**：停用/卸载本插件，重新启用旧插件或恢复原手动 MCP 条目即可；文档、数据库、外部知识目录与用户经验库完全不受影响。

## CLI 批处理

详见 [batch-cli.md](skills/ses-editor/references/batch-cli.md)。常用命令：

```bash
./bin/ses-batch read --read-only --manifest read.json --out-dir ./batch-out --summary read-summary.json
./bin/ses-batch validate --manifest docs.json --summary-only --summary validate-summary.json
./bin/ses-batch export --manifest exports.json --format docx --summary export-summary.json
./bin/ses-batch apply --manifest edits.json --dry-run --summary preview.json
./bin/ses-batch apply --manifest edits.json --state-file apply.state.json --summary apply-summary.json
```

## 独立构建与校验

在 SEP 仓库根目录执行：

```bash
pnpm plugin:sync-refs   # 从 docs/wp9-authoring-reference.md 同步写作参考分片
pnpm plugin:sync-codex  # 更新独立市场目录，和源文件一起提交，勿直接编辑生成目录
pnpm plugin:check       # 校验受限文件、本机路径、站内链接、5 套清单与同步一致性
pnpm plugin:package     # 输出 6 种宿主发行包到 release/plugin/
```

使用已安装的 Codex CLI 运行 `node --test scripts/plugin/codex-read.cjs`，验证仓库市场能读取全部 7 个技能和唯一的 `ses` 服务。CI 使用 Codex CLI 0.159.2。
