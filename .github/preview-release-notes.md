SES 标准化文件编辑系统 0.3.3 预览版。

## 本版更新（相对 0.3.2 Preview）

- **文档归档**。可从标准库首页归档文档，在「已归档」中查找或恢复。归档后正文和设置只读，仍可查看版本、运行质量检查、导出和复制。[#117](https://github.com/funtasy2333/SEP/pull/117) · [#123](https://github.com/funtasy2333/SEP/pull/123)
- **版本历史**。除首版外，可查看每个版本的修改并折叠未变内容。自动编号在同阶段递增次版本，阶段变化时递增主版本并将次版本归零。人工保存仍可自定义版本号。[#125](https://github.com/funtasy2333/SEP/pull/125)
- **标准分类与日期**。新建标准、文件设置和模板编辑支持搜索和选择 ICS、CCS 分类号。发布日期和实施日期按年、月、日分段输入，保存时校验日历日期。[#126](https://github.com/funtasy2333/SEP/pull/126)
- **表格编辑与 MCP**。拖动列分隔线时调整相邻列，表格总宽仍在版心内，单元格对齐与 DOCX 导出保持一致。MCP 可读取表格布局，并用 `patch_table` 局部修改单元格、行、表注、表脚注、表题和单位。[#124](https://github.com/funtasy2333/SEP/pull/124)
- **Word 公式排版**。块级公式使用 Word 原生显示模式，修复分式字号缩小的问题，保留公式居中和编号右对齐。[#121](https://github.com/funtasy2333/SEP/pull/121)
- **MCP 写作参考**。按 GB/T 1.1—2020 修订公式符号说明、列项、前言、章条结构和表格等写作示例。[#127](https://github.com/funtasy2333/SEP/pull/127)

## 应用内升级与退出

- 在网页「设置 → 升级 / 退出」中检查并安装新版本，提供两个通道：**稳定版**（GitHub Release，Windows x64 与 macOS Apple Silicon 优先下载自包含发布包）和**每次提交**（main 最新提交，需联网按源码构建，可能不稳定）。升级会自动备份数据库到 `output/upgrade-backups/`，新版本无法启动时自动恢复到升级前；不支持降级。
- 同一页面提供「创建 / 重建快捷方式」、「开机后台自启」开关与「退出 SES」。关闭网页不会退出 SES。
- 应用内升级、桌面集成与退出仅对通过启动脚本运行的 SES 可用。
- **从 0.1.1 及更早版本升级仍需手动一次**（见下方手动升级步骤）；升级到带有此功能的版本之后，即可在应用内升级。

## 下载与启动

- **Windows 10/11（64 位 x64，自包含）**：下载 `SES-0.3.3-preview-windows.zip`，完整解压后双击 `启动SES.cmd` 即可离线启动；双击 `退出SES.cmd` 退出。
- **macOS（Apple Silicon arm64，自包含）**：下载 `SES-0.3.3-preview-macos-arm64.zip`，完整解压后双击 `启动SES.command` 即可离线启动；双击 `退出SES.command` 退出。
- **macOS（通用源码包 / Intel）**：下载 `SES-0.3.3-preview-macos.zip`，安装 Node.js >=20.19.0、pnpm >=9 后完整解压并双击 `启动SES.command`（首次启动联网安装依赖并构建）。

从 0.1.1 及更早版本手动升级：先双击退出脚本停止旧版本，将旧目录中的 `packages/server/data/ses.db` 复制到新目录的同一位置后再启动新版本；升级前请备份整个旧目录。

访问 http://localhost:5173/（Windows 亦可使用 http://127.0.0.1:5173/），本地 MCP 地址为 http://127.0.0.1:3000/mcp。文档保存在 `packages/server/data/ses.db`，日志在 `.ses-run/`，启动前的数据库备份在 `output/startup-backups/`（数据库未变化时不重复备份，默认保留最近 10 份；升级备份默认保留最近 5 份）。详见包内 `使用说明.md`。

这是 Preview 版本，欢迎试用反馈。
