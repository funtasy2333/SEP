# 故障排查与路径定位

## 1. 检查本地 SES 定位与兼容性

```bash
node scripts/ses-locate.cjs --json
```

返回值 `status` 含义：
- `ok`：已找到兼容的本地 SES（便携版或源码版）。
- `missing`：未定位到 SES 安装目录。设置环境变量 `SES_HOME` 或在 `~/.ses/plugin-config.json`（Windows 为 `%USERPROFILE%\.ses\plugin-config.json`）写入：
  ```json
  {
    "sesHome": "/Applications/SES",
    "knowledgeDir": "/path/to/local-standards-raw",
    "userKnowledgeDir": "/path/to/my-expert-knowledge"
  }
  ```
- `incompatible`：本地 SES 版本超出插件 `compatibility.json` 支持范围。升级 SES 或切换到匹配的插件版本。
- `invalid`：指定的 `SES_HOME` 缺少 `scripts/ses-mcp.cjs`。请指向完整 SES 安装目录，勿单独复制入口脚本。

macOS 或 Windows 移动安装目录后，请在新位置运行新版 `启动SES.command` 或 `启动SES.cmd`，成功后重载插件。旧版可以通过 `SES.app` 或 `SES.lnk` 恢复路径。仍找不到时可在插件目录执行 `node scripts/ses-locate.cjs --set-home "<SES 安装目录>"`。若已有 `SES_HOME` 或 `sesHome`，请先检查该路径。WorkBuddy 当前仅加载插件中的技能、不支持插件内置 MCP，请在「技能 → 套件 → `+` 添加市场（`https://github.com/funtasy2333/SEP`）」安装技能后，独立配置 `ses` MCP（让 WorkBuddy 自动配置 stdio 启动器，或通过 Streamable HTTP 直连 `http://127.0.0.1:3000/mcp`），并用 `list_documents` 验证实际连接。

## 2. 路径含空格或中文

- 插件脚本与启动器全部通过参数数组（`shell: false`）执行，原生支持含空格、中文与括号的路径。
- Windows `.cmd` 使用 `"%~dp0..."` 引用；手动配置时请保持路径作为单个参数传入，勿拼接到 shell 字符串中。

## 3. 检查知识库与用户经验目录

```bash
node scripts/ses-knowledge.cjs status
```

若未配置外部 `knowledgeDir`，标准化答疑和审查仍可使用随包 `wiki/concepts/`，但必须提示“未核对外部原文/依据不足”，不得把未核实内容当作审查依据。

## 4. 检查重复插件与重复 MCP 注册

```bash
node scripts/ses-migrate-check.cjs --format markdown
```

若检测到已安装的独立 `standard-expert` 插件或手动配置的 `ses` MCP 条目，按报告建议停用旧插件或移除重复条目，避免技能重复触发和连接冲突。
