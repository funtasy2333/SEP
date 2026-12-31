# 环境配置指南

本文档说明 **SES 0.5.1 Preview** 的依赖要求。推荐先从 [Release](https://github.com/funtasy2333/SEP/releases/tag/v0.5.1-preview) 下载对应系统的压缩包；开发者可以使用 `git clone` 获取源码。下载链接和操作步骤见 [README：安装与启动](README.md#安装与启动)。

## 1. 按使用方式准备环境

| 依赖 | Windows x64 自包含包 | macOS arm64 自包含包 | macOS 通用源码包 | 从源码开发 |
| ---- | -------------------- | -------------------- | ---------------- | ---------- |
| Node.js | 已内置 24.24.0（源码模式按需安装便携版） | 已内置 24.24.0 | 手动安装，推荐 24.24.0 | 手动安装，推荐 24.24.0 |
| pnpm | 自包含启动无需（源码模式自动安装 10.33.0） | 自包含启动无需 | 手动安装，推荐 10.33.0 | 手动安装，推荐 10.33.0 |
| Windows PowerShell | 5.1 或更高版本，Windows 10/11 通常自带 | 无需 | 无需 | 使用 Windows 双击启动脚本时需要 |
| Git | 无需 | 无需 | 无需 | 使用 `git clone` 时需要 |
| Poppler | 无需 | 无需 | 无需 | 调试 PDF 排版时安装 |
| Python 3 | 无需 | 无需 | 无需 | 运行辅助检查、插件校验与打包脚本时需要 |

Windows x64 与 macOS arm64 自包含发布包已内置 Node.js、已构建的前后端产物与生产运行依赖，完整解压到可写的本地目录后即可离线启动；macOS 通用源码包会在首次启动时联网安装依赖并构建项目。

### Windows 压缩包

Windows x64 自包含发布包内置 Node.js、已构建的编辑器和服务端，以及运行依赖。完整解压后双击 `启动SES.cmd` 即可离线启动。通过「稳定版」升级时，会重新下载完整的 Windows ZIP。0.2.2 Preview 及更早的源码包（或切换到「每次提交」通道时）按下文联网补齐依赖。

Playwright 浏览器测试和暂停中的 PDF 排版工具可在源码开发环境使用。

支持 Windows 10/11 64 位。在源码或「每次提交」模式下双击 `启动SES.cmd` 后，脚本会：

1. 检查已有 Node.js 是否兼容；缺少兼容版本时，在 SES 目录内安装经过 SHA256 校验的便携版 Node.js 24.24.0。
2. 在 SES 目录内安装 pnpm 10.33.0。
3. 按锁文件安装项目依赖，检查 SQLite 原生模块。
4. 构建项目、备份已有数据库，启动前后端并打开浏览器。

Node.js 与 pnpm 保存在 `.ses-tools/` 中，无需先手动安装，也不要求配置全局 pnpm。退出服务时双击 `退出SES.cmd`。

### macOS 压缩包

Apple Silicon 自包含包使用 `-macos-arm64.zip` 文件名，内置原生 arm64 Node.js、已构建的程序和运行依赖。完整解压后双击 `启动SES.command` 即可离线启动。新版本在「稳定版」中优先选择 arm64 自包含包，旧版仍可使用通用源码包升级。下文的安装步骤适用于通用源码包。

需要先手动安装 Node.js 和 pnpm，启动脚本会检查版本，然后安装项目依赖并构建。启动时会跳过开发测试用的 Playwright Chromium 下载。

1. 下载并安装 [Node.js 24.24.0（macOS 安装包）](https://nodejs.org/dist/v24.24.0/node-v24.24.0.pkg)。
2. 打开终端，安装 pnpm：

   ```bash
   npm install -g pnpm@10.33.0
   ```

3. 检查版本：

   ```bash
   node --version   # 推荐 v24.24.0
   pnpm --version   # 推荐 10.33.0
   ```

4. 在解压后的 SES 目录中双击 `启动SES.command`；退出时双击 `退出SES.command`。

如果脚本没有执行权限，在终端进入该目录后运行：

```bash
chmod +x 启动SES.command 退出SES.command scripts/ses-local.sh scripts/ses-desktop.sh
if [ -f ses-mcp.command ]; then chmod +x ses-mcp.command; fi
```

## 2. 手动配置时的版本要求

### Node.js

推荐使用已经验证的 **Node.js 24.24.0**。项目声明的最低版本为 **20.19.0**，实际运行还需要同时满足前端 Vite 和 SQLite 原生模块的版本要求：

- Node.js 24（推荐）：如 **24.24.0**。
- Node.js 22：至少 **22.12.0**。
- Node.js 20：至少 **20.19.0**。
- Windows 启动脚本还接受当前 SQLite 依赖支持的 Node.js 23、25；未识别为兼容版本时会使用本地便携版。

请优先选择推荐版本。Node.js 21、22.0–22.11 不满足当前工具链要求；更新的主版本需要先确认项目依赖兼容性。

官方下载：[Node.js 24.24.0](https://nodejs.org/dist/v24.24.0/)。

### pnpm

最低版本为 **9.0**，推荐固定使用 **10.33.0**，与 Windows 启动脚本和 Preview 发布验证环境一致：

```bash
npm install -g pnpm@10.33.0
```

项目使用 pnpm Workspace 和 `pnpm-lock.yaml` 管理依赖。固定版本有助于保持锁文件与依赖构建配置一致；Windows 压缩包使用本地 pnpm，无需执行上述全局安装命令。

### 项目依赖与 SQLite

Vue、NestJS、TypeScript、`better-sqlite3` 等项目依赖由启动脚本或 `pnpm install --frozen-lockfile` 统一安装，不需要逐个手动安装。SQLite 随 `better-sqlite3` 依赖使用，无需另行配置数据库服务。

依赖可能包含与操作系统、CPU 架构和 Node.js 版本相关的原生模块。请在目标系统上安装依赖；已有依赖与环境不兼容时，应在当前环境重新安装或重建，并优先确认 Node.js 版本符合要求。

如果安装日志出现 `node-gyp` 编译错误，请先检查版本和预编译包下载是否正常。只有确实需要从源码编译原生模块时，才按 `node-gyp` 的要求补充 Python 和对应平台的编译工具。

## 3. 可选依赖

### 导出字体

PDF 由 SES 后端所在的机器排版。要输出指定字体，该机器需要安装 **Times New Roman** 以及宋体、黑体等文档字体；列项破折号单独使用 Times New Roman。缺少字体时，浏览器会使用系统替代字体。DOCX 保存字体名称，打开文件的机器也需要具备对应字体。

### Poppler：开发环境中的 PDF 排版

0.5.1 Preview 暂停 PDF 导出。以下配置适用于开发调试。

PDF 版式预览使用 `@vivliostyle/cli` 排版，并通过 Poppler 的 `pdftotext`、`pdfinfo` 定位目次页码和核对页数。**编辑文档、导出 DOCX 无需安装 Poppler。**

- macOS：运行 `brew install poppler`（使用已安装的 Homebrew）。
- Windows：安装 Poppler，将包含 `pdftotext.exe`、`pdfinfo.exe` 的目录加入 `PATH`，再退出并重新启动 SES。
- Linux（Ubuntu/Debian，源码方式）：运行 `sudo apt install poppler-utils`。

验证命令：

```bash
pdftotext -v
pdfinfo -v
```

服务端会检查这两个命令。Vivliostyle 的排版浏览器可能在首次生成 PDF 时另行联网下载。开发者可在运行 Playwright 浏览器测试前，按需执行 `node packages/server/node_modules/playwright-chromium/cli.js install chromium`。

### Git：获取开发源码

Git 仅用于克隆、更新源码和版本管理。压缩包用户无需安装 Git。

下载：[Git](https://git-scm.com/downloads)。安装后可用 `git --version` 验证。

### Python 3：辅助工具

部分 DOCX 检查、XML 外部校验、一体化插件校验与打包（`pnpm plugin:check` / `pnpm plugin:package`）以及发布打包脚本使用 Python 3。直接运行 SES 和日常前后端开发无需预装 Python；需要使用这些辅助工具时，再根据脚本要求准备环境。

下载：[Python](https://www.python.org/downloads/)。可用 `python --version` 或 macOS/Linux 上的 `python3 --version` 验证。

## 4. 开发者：从源码安装与启动

先准备 Git、Node.js 24.24.0 和 pnpm 10.33.0。Windows 首次克隆时可将下方第一条命令替换为 `git clone -c core.autocrlf=false https://github.com/funtasy2333/SEP.git`。该设置仅对本仓库生效，可避免检出时把测试夹具的 LF 转为 CRLF，导致 XML 比对和正则替换测试误报。

```bash
git clone https://github.com/funtasy2333/SEP.git
cd SEP

# 按锁文件安装整个工作区的依赖
pnpm install --frozen-lockfile

# 同时启动前后端开发服务
pnpm dev
```

依赖安装涵盖 `packages/client`、`packages/server`、`packages/shared`、`packages/io` 四个子包。Windows 安装 `better-sqlite3` 时需从 GitHub Releases 下载匹配的预编译包。若下载失败或没有匹配版本，安装程序可能回退到 `node-gyp` 源码编译，此时需准备 Python 3 和 Visual Studio Build Tools 的「使用 C++ 的桌面开发」工作负载。

访问 [http://localhost:5173/](http://localhost:5173/)。Windows 上若 Vite 仅监听 IPv6 回环地址 `[::1]:5173`，请保留 `localhost`，此时 `127.0.0.1:5173` 无法连接。开发服务在前台运行，按 Ctrl+C 停止。也可以分别启动：

```bash
pnpm dev:client   # 前端
pnpm dev:server   # 后端
```

构建所有工作区包：

```bash
pnpm build
```

双击启动脚本仅构建后端并在源码、依赖或 Node 版本变化时才重新构建（设置 `SES_FORCE_BUILD=1` 可强制重建）；修改后端代码后，请先退出服务再重新启动。使用双击启动方式前，应先停止原终端中的开发服务。

## 5. 下载来源与联网要求

### Windows 自动选择来源

Windows 启动脚本优先尝试官方来源，下载或安装失败后再自动重试中国大陆 npmmirror 镜像。连接情况通过实际 HTTPS 请求和安装结果判断，不依赖 ICMP ping。

此逻辑覆盖便携 Node.js、本地 pnpm 和项目依赖的安装重试；不修改全局 npm 源。两个来源都失败时，脚本会显示错误并停止，请检查网络或代理后重新运行。

### macOS 与手动安装

macOS 启动脚本以及手动执行的 `npm`、`pnpm` 命令沿用各自已有的来源和网络配置，不包含 Windows 的自动镜像切换逻辑。

首次启动和补齐依赖需要联网。Node.js 与 pnpm 安装完成后，仍需要完成 SES 项目依赖安装和构建，才能启动服务。

## 6. 端口、日志与数据

| 项目 | 默认地址或位置 |
| ---- | -------------- |
| 编辑器 | `http://localhost:5173/`；Windows 启动脚本打开 `http://127.0.0.1:5173/` |
| 后端 API | `http://127.0.0.1:3000/api` |
| MCP | `http://127.0.0.1:3000/mcp` |
| 文档数据库 | `packages/server/data/ses.db` |
| 启动前数据库备份 | `output/startup-backups/`（自上次备份后未变化则跳过，默认保留最近 10 份，`SES_STARTUP_BACKUP_KEEP` 可调） |
| 应用内升级前数据库备份 | `output/upgrade-backups/`（默认保留最近 5 份，`SES_UPGRADE_BACKUP_KEEP` 可调） |
| 启动脚本日志 | `.ses-run/` |
| 升级日志与结果 | `.ses-run/upgrade.log`、`.ses-run/upgrade-status.json` |
| 升级临时目录（含升级锁） | `.ses-update/` |
| Windows 本地运行环境 | `.ses-tools/` |

文件位置均相对于 SES 目录。关闭启动脚本窗口后，后台服务仍会运行；使用对应的退出脚本停止服务，文档数据会保留。端口 `3000`、`5173` 被其他程序占用时，请先停止占用程序。

默认使用回环 HTTP，信任同一台机器上的进程。请勿通过反向代理、端口转发或隧道把外部流量转给回环服务。Vite 开发服务仅供本机使用。单机桌面启动器和 MCP 请继续使用回环模式。详见 [本地接入 MCP](docs/wp9-mcp-local-setup.md)。

### 局域网访问

将 `SES_LISTEN_HOST` 设为局域网 IP 或其他非回环地址时，SES 在启动时强制启用双向 HTTPS（mTLS）。后端的 `PORT`（默认 `3000`）和构建版编辑器的 `5173` 使用相同的证书与权限配置。配置缺失或无效时，服务拒绝启动。

1. 准备服务端证书及私钥，以及签发客户端证书的 CA 证书。服务端证书的使用者可选名称（SAN）应包含浏览器将要访问的 DNS 名称或 IP 地址。为每位使用者分别签发客户端证书，以便独立撤销授权。私钥须保存在有访问权限限制的目录中，避开仓库和前端静态目录。
2. 从每位使用者的客户端叶证书读取 SHA-256 指纹，例如运行 `openssl x509 -in client.pem -noout -fingerprint -sha256`，将输出中等号后面的指纹填入角色列表。多个指纹用逗号分隔，十六进制字母大小写均可，冒号可保留。至少为一个角色配置指纹，每个指纹只能出现一次。SES 先验证客户端证书的 CA 信任链，再按叶证书指纹授权。
3. 在 SES 根目录的 `.env` 中设置以下变量，或在启动服务的终端中设置同名环境变量。把示例地址、证书绝对路径和指纹替换为实际值。

   ```dotenv
   SES_LISTEN_HOST=192.168.1.20
   SES_ALLOWED_HOSTS=ses-pc.local
   PORT=3000
   SES_LAN_SERVER_CERT=/srv/ses-tls/server.pem
   SES_LAN_SERVER_KEY=/srv/ses-tls/server-key.pem
   SES_LAN_CLIENT_CA=/srv/ses-tls/client-ca.pem
   SES_LAN_READERS=1111111111111111111111111111111111111111111111111111111111111111
   SES_LAN_EDITORS=2222222222222222222222222222222222222222222222222222222222222222
   ```

   三个 `SES_LAN_*` 证书路径都须指向可读的 PEM 文件，并使用绝对路径（Windows 示例 `C:\SES-TLS\server.pem`）。`SES_ALLOWED_HOSTS` 用逗号分隔浏览器使用的主机名或 IP，可带端口。监听地址是具体、非通配地址时会自动加入 Host 允许列表。如果同一主机名用于两个端口，可以像示例一样省略端口。

4. 停止旧实例，按下文手动启动构建后的服务。客户端将签发服务端证书的 CA 导入系统或浏览器的受信任证书库，并导入自己的客户端证书及对应私钥（浏览器通常支持 `.p12` 或 `.pfx`）。访问 `https://ses-pc.local:5173/` 或 `https://ses-pc.local:3000/`，并在浏览器提示时选用自己的证书。编辑器和 API 通过同一个 HTTPS 来源通信。示例主机名应解析到 SES 主机，并与服务端证书匹配。

| 角色 | 可访问的数据 |
| ---- | ----------- |
| `SES_LAN_READERS` | 整库只读，共享数据接口仅允许 `GET` 和 `HEAD`，包括 SSE 变更订阅 |
| `SES_LAN_EDITORS` | 整库读写，覆盖以上共享数据接口 |

共享数据接口包括 `/api/documents`、`/api/templates`、`/api/versions` 和 `/api/convert`。两个角色均无法使用系统接口、MCP 或会话票据。局域网模式与本机 HTTP 工具不兼容。

#### 手动启动局域网服务

从源码部署时，在 SES 根目录执行 `pnpm build` 并将 `SES_CLIENT_DIST` 指向已构建的 `packages/client/dist`。例如在 Bash 中运行：

```bash
pnpm build
SES_CLIENT_DIST="$PWD/packages/client/dist" pnpm --filter @ses/server start:prod
```

使用自包含包时，在 SES 根目录执行对应命令。服务以 `packages/server` 为工作目录，以便加载同一份 `.env` 和文档数据库。

```bash
# macOS arm64
mkdir -p packages/server
cd packages/server
SES_CLIENT_DIST="$PWD/../../.ses-runtime/client" ../../.ses-runtime/node ../../.ses-runtime/server/dist/main.js
```

```powershell
# Windows x64
$sesRoot = (Get-Location).Path
New-Item -ItemType Directory -Force -Path "$sesRoot\packages\server" | Out-Null
Set-Location "$sesRoot\packages\server"
$env:SES_CLIENT_DIST = "$sesRoot\.ses-runtime\client"
& "$sesRoot\.ses-runtime\node.exe" "$sesRoot\.ses-runtime\server\dist\main.js"
```

#### 迁移、撤销与回退

- **迁移局域网实例**。先保存或导出未提交的草稿，停止旧实例并备份 `packages/server/data/`。将原来访问局域网 HTTP 地址的书签和集成更新为 HTTPS，并为访问者配置客户端证书。仍需桌面启动器、MCP 或本机 HTTP 工具时，请继续在回环模式使用。
- **撤销或更换使用者证书**。从角色列表中删除旧证书指纹或换入新指纹，然后重启服务，让新的授权配置作用于后续连接。若已不需要任何局域网访问，可直接切回回环模式。
- **切回本机模式**。保存草稿并停止局域网服务。从 `.env` 和启动环境中移除非回环的 `SES_LISTEN_HOST` 设置，或将其设为 `127.0.0.1`。清理仅用于局域网的 `SES_LAN_*` 和 `SES_ALLOWED_HOSTS` 项，以及为手动启动设置的 `SES_CLIENT_DIST`，关闭为局域网配置的入站规则。使用原 SES 安装目录重新启动后，在本机访问 HTTP 编辑器和 MCP 地址。切换监听模式无需迁移数据库或降级程序。

## 7. 应用内升级与退出

SES 在「设置 → 升级 / 退出」中提供升级与退出。**关闭网页不会退出 SES**；退出需要点击「退出 SES」或运行退出脚本。

### 可用条件

启动脚本在启动后端时设置环境变量 `SES_LAUNCHER`（macOS 为 `macos`，Windows 为 `windows`），服务端据此判断是否由官方启动脚本管理。只有这种方式启动的 SES 才允许应用内升级与退出；`pnpm dev`、手动运行 `node dist/main.js` 等方式不提供。不要手动设置这个变量。

### 升级通道与联网

| 通道 | 来源 | 说明 |
| ---- | ---- | ---- |
| 稳定版 | GitHub Release 的发布包 | 默认通道 |
| 每次提交 | main 分支最新提交的源码归档 | 可能不稳定 |

检查和下载新版本需要能访问 GitHub。升级后的首次启动会按锁文件补装依赖并重新构建，也需要联网（Windows 同样优先官方来源、失败再重试 npmmirror 镜像）。不修改全局 npm 源。

### 升级流程与数据安全

升级由 `scripts/ses-upgrade.sh`（macOS）或 `scripts/ses-upgrade.ps1`（Windows）执行：服务端把它和 `scripts/apply-update.cjs` 复制到 `.ses-update/` 后以独立进程运行，因此替换 `scripts/` 目录时不会影响正在运行的脚本。Windows 上服务端不直接分离拉起 PowerShell（无控制台时 PowerShell 5.1 不能可靠运行），而是分离拉起 `node scripts/run-detached.cjs powershell.exe ...`（升级时同样使用复制到 `.ses-update/` 的副本），由它以子进程运行 PowerShell 并把输出写入日志；退出脚本同理。流程为：停止服务 → 备份数据库 → 解压 → 替换程序文件 → 启动新版本 → 清理。

- 使用系统自带工具解压：macOS 使用 `ditto`，Windows 使用 PowerShell 5.1 的 `Expand-Archive`；脚本使用启动时记录的 Node.js 运行升级逻辑。
- 数据库：停止服务后把 `packages/server/data/ses.db`（及存在的 `-wal`、`-shm`）复制到 `.ses-update/db-backup/`；升级成功后移动到 `output/upgrade-backups/ses-before-upgrade-<时间戳>/`，并自动裁剪只保留最近 5 份（可通过 `SES_UPGRADE_BACKUP_KEEP` 调整；启动脚本也会同步裁剪）。
- 替换文件与回滚优先使用升级包里新版本的 `scripts/apply-update.cjs`（先复制为 `.ses-update/apply-update.next.cjs` 并做语法检查，不可用则回退到当前版本），这样新版本新增的程序文件也会被安装；备份、恢复数据库、状态文件等仍由当前版本处理。
- 整目录替换 `packages/{client,server,shared,io}/src`、`packages/client/public`、`packages/server/resources`，旧文件不会残留；其余程序文件逐个替换。
- 绝不改动：`packages/server/data/`、任何层级的 `node_modules`、`.ses-tools/`、`.ses-run/`、`output/`、`.ses-update/`、`.env`。路径超出 SES 目录、落入上述目录或经符号链接逃出目录的升级包会被整体拒绝。
- 任一步失败（包括新版本构建或启动失败）：回滚程序文件、恢复数据库、启动原版本，并在 `.ses-run/upgrade-status.json` 记录 `rolled-back`；原版本也无法启动时记录 `failed`，需要手动运行启动脚本。
- 不支持降级：TypeORM 会随版本同步表结构，降级可能丢失列数据。

### 排查

- 过程日志：`.ses-run/upgrade.log`；最终状态：`.ses-run/upgrade-status.json`（`state` 为 `running`、`succeeded`、`rolled-back` 或 `failed`）。
- `.ses-update/lock` 是升级锁，升级结束时自动删除。如果升级进程被强制终止导致残留，确认没有升级在进行后可手动删除该目录。
- 失败时 `.ses-update/db-backup/` 和 `.ses-update/rollback/` 会保留，可用于手动恢复。
