SES 标准化文件编辑系统 0.5.1 预览版。

## 本版更新（相对 0.5.0 Preview）

- **启动器自动登记安装目录**。macOS（`启动SES.command`）与 Windows（`启动SES.cmd`）启动器通过就绪检查后，自动更新 `~/.ses/last-install.json`；独立安装的插件可据此直接定位任意解压目录，无需手动配置 `SES_HOME`。[#183](https://github.com/funtasy2333/SEP/pull/183)
- **多宿主插件适配与快捷方式定位增强**。Codex 市场使用独立目录以兼容 Agent Plugins 1.0.0；Antigravity 从 `rules/AGENTS.md` 加载完整规则并拆分长参考避免截断；Windows 端改为纯 Node.js 直接解析 `SES.lnk`（完整兼容含中文、空格与方括号路径），自动定位跳过市场缓存。[#183](https://github.com/funtasy2333/SEP/pull/183)
- **标准化知识库扩充**。一体化插件内置可离线检索的标准化概念蒸馏库扩充至 287 页（新增 96 篇并同步索引与 Codex 镜像）。[#184](https://github.com/funtasy2333/SEP/pull/184)
- **WorkBuddy 接入指引更新**。明确 WorkBuddy 当前仅加载插件技能、不自动加载插件内置 MCP，提供「技能 → 套件 → `+` 添加市场安装技能」+「通用提示词独立安装 `ses` MCP」的两步指引，并保持 Streamable HTTP 直连方式不变。详见[一体化插件说明](https://github.com/funtasy2333/SEP/blob/v0.5.1-preview/plugins/ses-standard-expert/README.md)。

## 应用内升级与退出

- 在网页「设置 → 升级 / 退出」中检查并安装新版本，提供两个通道：**稳定版**（GitHub Release，Windows x64 与 macOS Apple Silicon 优先下载自包含发布包）和**每次提交**（main 最新提交，需联网按源码构建，可能不稳定）。升级会自动备份数据库到 `output/upgrade-backups/`，新版本无法启动时自动恢复到升级前；不支持降级。
- 同一页面提供「创建 / 重建快捷方式」、「开机后台自启」开关与「退出 SES」。关闭网页不会退出 SES。
- 应用内升级、桌面集成与退出仅对通过启动脚本运行的 SES 可用。
- **从 0.1.1 及更早版本升级仍需手动一次**（见下方手动升级步骤）；升级到带有此功能的版本之后，即可在应用内升级。

## 下载与启动

- **Windows 10/11（64 位 x64，自包含）**：下载 `SES-0.5.1-preview-windows.zip`，完整解压后双击 `启动SES.cmd` 即可离线启动；双击 `退出SES.cmd` 退出。
- **macOS（Apple Silicon arm64，自包含）**：下载 `SES-0.5.1-preview-macos-arm64.zip`，完整解压后双击 `启动SES.command` 即可离线启动；双击 `退出SES.command` 退出。
- **macOS（通用源码包 / Intel）**：下载 `SES-0.5.1-preview-macos.zip`，安装 Node.js >=20.19.0、pnpm >=9 后完整解压并双击 `启动SES.command`（首次启动联网安装依赖并构建）。

三个 ZIP 包解压后都只有一个 `SES` 文件夹。手动更新前请退出 SES 并备份旧目录。若旧目录名带版本号，可先将其改为 `SES`，再将同平台、同类型的新包解压到它的上一级目录。选择合并文件夹并覆盖同名程序文件，保留 `packages/server/data/`。如果解压工具只提供整目录替换，请改用应用内升级，避免丢失文档。更名后可在「设置」中重建快捷方式。

从 0.1.1 及更早版本手动升级：先双击退出脚本停止旧版本，将旧目录中的 `packages/server/data/ses.db` 复制到新目录的同一位置后再启动新版本；升级前请备份整个旧目录。

访问 http://localhost:5173/（Windows 亦可使用 http://127.0.0.1:5173/），本地 MCP 地址为 http://127.0.0.1:3000/mcp。文档保存在 `packages/server/data/ses.db`，日志在 `.ses-run/`，启动前的数据库备份在 `output/startup-backups/`（数据库未变化时不重复备份，默认保留最近 10 份；升级备份默认保留最近 5 份）。详见包内 `使用说明.md`。

这是 Preview 版本，欢迎试用反馈。
