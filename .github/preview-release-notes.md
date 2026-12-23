SES 标准化文件编辑系统 0.4.0 预览版。

## 本版更新（相对 0.3.4 Preview）

- **已有文档也能换模板**。在文档设置的「标准类别与模板」中选择自定义模板或切回默认模板，保留正文、前言和中文名称。默认仅补全空字段，也可以只换版式，或用模板中的非空预设覆盖对应字段。MCP 新增 `apply_template` 工具。[#155](https://github.com/funtasy2333/SEP/pull/155)
- **新建文档**。选定标准类别后可直接选择对应模板。切换模板时会保留手动填写的内容。[#155](https://github.com/funtasy2333/SEP/pull/155)
- **文档检查**。术语使用统计现已涵盖标题、表题和附录。修复多层破折号列项拆分后误报缺少引出语的问题，并修正从检查结果跳转到列项时的位置。[#152](https://github.com/funtasy2333/SEP/pull/152) [#156](https://github.com/funtasy2333/SEP/pull/156)
- **Word 导出**。修复公式后方的表格跨页时未生成续表，以及目次页码域更新异常的问题。[#151](https://github.com/funtasy2333/SEP/pull/151)
- **终结线排版**。Word 导出和 HTML 打印版中的终结线由 1.5 磅调为 1.25 磅，与前文末行的间距统一为 25 磅。[#159](https://github.com/funtasy2333/SEP/pull/159)
- **依赖更新**。升级多项第三方依赖，减少已知安全风险。详见[依赖复查记录](https://github.com/funtasy2333/SEP/blob/v0.4.0-preview/docs/qa/issue-149-dependencies.md)。[#153](https://github.com/funtasy2333/SEP/pull/153)

## 应用内升级与退出

- 在网页「设置 → 升级 / 退出」中检查并安装新版本，提供两个通道：**稳定版**（GitHub Release，Windows x64 与 macOS Apple Silicon 优先下载自包含发布包）和**每次提交**（main 最新提交，需联网按源码构建，可能不稳定）。升级会自动备份数据库到 `output/upgrade-backups/`，新版本无法启动时自动恢复到升级前；不支持降级。
- 同一页面提供「创建 / 重建快捷方式」、「开机后台自启」开关与「退出 SES」。关闭网页不会退出 SES。
- 应用内升级、桌面集成与退出仅对通过启动脚本运行的 SES 可用。
- **从 0.1.1 及更早版本升级仍需手动一次**（见下方手动升级步骤）；升级到带有此功能的版本之后，即可在应用内升级。

## 下载与启动

- **Windows 10/11（64 位 x64，自包含）**：下载 `SES-0.4.0-preview-windows.zip`，完整解压后双击 `启动SES.cmd` 即可离线启动；双击 `退出SES.cmd` 退出。
- **macOS（Apple Silicon arm64，自包含）**：下载 `SES-0.4.0-preview-macos-arm64.zip`，完整解压后双击 `启动SES.command` 即可离线启动；双击 `退出SES.command` 退出。
- **macOS（通用源码包 / Intel）**：下载 `SES-0.4.0-preview-macos.zip`，安装 Node.js >=20.19.0、pnpm >=9 后完整解压并双击 `启动SES.command`（首次启动联网安装依赖并构建）。

从 0.1.1 及更早版本手动升级：先双击退出脚本停止旧版本，将旧目录中的 `packages/server/data/ses.db` 复制到新目录的同一位置后再启动新版本；升级前请备份整个旧目录。

访问 http://localhost:5173/（Windows 亦可使用 http://127.0.0.1:5173/），本地 MCP 地址为 http://127.0.0.1:3000/mcp。文档保存在 `packages/server/data/ses.db`，日志在 `.ses-run/`，启动前的数据库备份在 `output/startup-backups/`（数据库未变化时不重复备份，默认保留最近 10 份；升级备份默认保留最近 5 份）。详见包内 `使用说明.md`。

这是 Preview 版本，欢迎试用反馈。
