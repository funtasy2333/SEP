SES 标准化文件编辑系统 0.3.4 预览版。

## 本版更新（相对 0.3.3 Preview）

- **导出目次**。当正文超过 1 万字且含有带标题的第三级或更深层级的条时，目次会展开章和附录下的直属条目。较短或层级较浅的文档保留简洁目次。[#136](https://github.com/funtasy2333/SEP/pull/136)
- **Word 排版**。横排和竖排文档的终结线均加粗至 1.5 磅。[#137](https://github.com/funtasy2333/SEP/pull/137)
- **XML 校验**。补充对版本快照和表格行组的校验，复用 ZIP 解析结果，避免重复解析。[#129](https://github.com/funtasy2333/SEP/pull/129)
- **升级与启动**。修复切换版本或从源码启动时可能加载旧版编辑器的问题。[#138](https://github.com/funtasy2333/SEP/pull/138)
- **运行环境**。Windows x64 和 macOS Apple Silicon 自包含包内置的 Node.js 升级至 24.24.0。[#139](https://github.com/funtasy2333/SEP/pull/139)

## 应用内升级与退出

- 在网页「设置 → 升级 / 退出」中检查并安装新版本，提供两个通道：**稳定版**（GitHub Release，Windows x64 与 macOS Apple Silicon 优先下载自包含发布包）和**每次提交**（main 最新提交，需联网按源码构建，可能不稳定）。升级会自动备份数据库到 `output/upgrade-backups/`，新版本无法启动时自动恢复到升级前；不支持降级。
- 同一页面提供「创建 / 重建快捷方式」、「开机后台自启」开关与「退出 SES」。关闭网页不会退出 SES。
- 应用内升级、桌面集成与退出仅对通过启动脚本运行的 SES 可用。
- **从 0.1.1 及更早版本升级仍需手动一次**（见下方手动升级步骤）；升级到带有此功能的版本之后，即可在应用内升级。

## 下载与启动

- **Windows 10/11（64 位 x64，自包含）**：下载 `SES-0.3.4-preview-windows.zip`，完整解压后双击 `启动SES.cmd` 即可离线启动；双击 `退出SES.cmd` 退出。
- **macOS（Apple Silicon arm64，自包含）**：下载 `SES-0.3.4-preview-macos-arm64.zip`，完整解压后双击 `启动SES.command` 即可离线启动；双击 `退出SES.command` 退出。
- **macOS（通用源码包 / Intel）**：下载 `SES-0.3.4-preview-macos.zip`，安装 Node.js >=20.19.0、pnpm >=9 后完整解压并双击 `启动SES.command`（首次启动联网安装依赖并构建）。

从 0.1.1 及更早版本手动升级：先双击退出脚本停止旧版本，将旧目录中的 `packages/server/data/ses.db` 复制到新目录的同一位置后再启动新版本；升级前请备份整个旧目录。

访问 http://localhost:5173/（Windows 亦可使用 http://127.0.0.1:5173/），本地 MCP 地址为 http://127.0.0.1:3000/mcp。文档保存在 `packages/server/data/ses.db`，日志在 `.ses-run/`，启动前的数据库备份在 `output/startup-backups/`（数据库未变化时不重复备份，默认保留最近 10 份；升级备份默认保留最近 5 份）。详见包内 `使用说明.md`。

这是 Preview 版本，欢迎试用反馈。
