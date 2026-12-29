SES 标准化文件编辑系统 0.5.0 预览版。

## 本版更新（相对 0.4.2 Preview）

- **在对话中编辑文档**。支持 MCP Apps 的客户端可通过 `open_document_view` 打开内嵌编辑器，选中文字即可添加到对话。宿主限制交互时，可使用只读预览或工作台链接。[#172](https://github.com/funtasy2333/SEP/pull/172)
- **按需启动 SES**。三个安装包均包含 `scripts/ses-mcp.cjs` 和配套脚本。Windows 使用 `ses-mcp.cmd`，macOS 使用 `ses-mcp.command`。列出工具时无需启动 SES，首次调用文档工具时再自动启动。[#174](https://github.com/funtasy2333/SEP/pull/174) · [#175](https://github.com/funtasy2333/SEP/pull/175)
- **标准化专家一体化插件**。插件提供标准化知识库、起草与审查技能、MCP 桥接和批处理工具，需[单独安装](https://github.com/funtasy2333/SEP/blob/v0.5.0-preview/plugins/ses-standard-expert/README.md)。启用插件后，无需再手动配置同一服务。[#180](https://github.com/funtasy2333/SEP/pull/180)
- **编辑反馈**。编辑器会短暂高亮 AI 修改的内容。修复了内嵌编辑器中表格草稿写入失败、保存后警告未消失的问题。[#173](https://github.com/funtasy2333/SEP/pull/173) · [#178](https://github.com/funtasy2333/SEP/pull/178)
- **Word 导出**。修复了 Windows 版 Word 打开部分导出文档时提示内容无法读取的问题，以及图片后紧接表格时续表识别异常的问题。[#177](https://github.com/funtasy2333/SEP/pull/177) · [#176](https://github.com/funtasy2333/SEP/pull/176)

## 应用内升级与退出

- 在网页「设置 → 升级 / 退出」中检查并安装新版本，提供两个通道：**稳定版**（GitHub Release，Windows x64 与 macOS Apple Silicon 优先下载自包含发布包）和**每次提交**（main 最新提交，需联网按源码构建，可能不稳定）。升级会自动备份数据库到 `output/upgrade-backups/`，新版本无法启动时自动恢复到升级前；不支持降级。
- 同一页面提供「创建 / 重建快捷方式」、「开机后台自启」开关与「退出 SES」。关闭网页不会退出 SES。
- 应用内升级、桌面集成与退出仅对通过启动脚本运行的 SES 可用。
- **从 0.1.1 及更早版本升级仍需手动一次**（见下方手动升级步骤）；升级到带有此功能的版本之后，即可在应用内升级。

## 下载与启动

- **Windows 10/11（64 位 x64，自包含）**：下载 `SES-0.5.0-preview-windows.zip`，完整解压后双击 `启动SES.cmd` 即可离线启动；双击 `退出SES.cmd` 退出。
- **macOS（Apple Silicon arm64，自包含）**：下载 `SES-0.5.0-preview-macos-arm64.zip`，完整解压后双击 `启动SES.command` 即可离线启动；双击 `退出SES.command` 退出。
- **macOS（通用源码包 / Intel）**：下载 `SES-0.5.0-preview-macos.zip`，安装 Node.js >=20.19.0、pnpm >=9 后完整解压并双击 `启动SES.command`（首次启动联网安装依赖并构建）。

三个 ZIP 包解压后都只有一个 `SES` 文件夹。手动更新前请退出 SES 并备份旧目录。若旧目录名带版本号，可先将其改为 `SES`，再将同平台、同类型的新包解压到它的上一级目录。选择合并文件夹并覆盖同名程序文件，保留 `packages/server/data/`。如果解压工具只提供整目录替换，请改用应用内升级，避免丢失文档。更名后可在「设置」中重建快捷方式。

从 0.1.1 及更早版本手动升级：先双击退出脚本停止旧版本，将旧目录中的 `packages/server/data/ses.db` 复制到新目录的同一位置后再启动新版本；升级前请备份整个旧目录。

访问 http://localhost:5173/（Windows 亦可使用 http://127.0.0.1:5173/），本地 MCP 地址为 http://127.0.0.1:3000/mcp。文档保存在 `packages/server/data/ses.db`，日志在 `.ses-run/`，启动前的数据库备份在 `output/startup-backups/`（数据库未变化时不重复备份，默认保留最近 10 份；升级备份默认保留最近 5 份）。详见包内 `使用说明.md`。

这是 Preview 版本，欢迎试用反馈。
