# #149 第三方依赖升级与复查

## 审计口径

在同一审计源下按 `pnpm audit --json` 的 `advisories` 条目计数，同一条涉及多个版本或路径只计一次。原始报告留在受限渠道。

| 主锁文件 | 严重 | 高危 | 中危 | 低危 | 合计 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 基线 `810fc00` | 9 | 107 | 113 | 23 | 252 |
| 第 3 批完成后 | 0 | 22 | 8 | 0 | 30 |

[#149](https://github.com/funtasy2333/SEP/issues/149) 的历史快照跨清单共 307 条。合并后待默认分支依赖图刷新，按清单和严重程度在 [Dependabot](https://github.com/funtasy2333/SEP/security/dependabot) 核对实际开放数，逐条对照下表。另查历史上未列补丁的 DOMPurify 低危项，本地未报不能证明该项已关闭。

## 分批变更

- 第 0 批（`7b7dcb1`）删除客户端冗余 npm 锁及服务端未直接使用的 multer 和类型声明。NestJS 仍通过平台适配器引入 multer。
- 第 1 批（`676ff37`）升级 MCP SDK 至 1.32.3、Vivliostyle CLI 至 11.6.1，刷新编辑器、网络、数据库和构建依赖，限定 PDF 依赖覆盖范围。
- 第 2 批（`91c7433`）将 client、io、shared 迁至 Vitest 4.1.12，客户端使用 happy-dom 21.0.4。两者分别支持 Node 20/22/24+ 和 20+。根项目维持 Node ≥20.19.0，PDF 工具 CLI 原已要求 Node ≥22.12，完整回归需满足后者。
- 第 3 批（`8d29ef1`、`98d3cf3`）将 client、io、server 及 `spike/wp7-docx-word` 的 KaTeX 统一到 0.19.1，保持服务端 webpack 外置版本一致。修正 Markdown 依赖，并由服务端直接声明 zod，使 MCP SDK 单独解析到 4.6.7，保留浏览器工具所需的 3.x。

## Linux 专项验证

- 使用 Node 24.19.0、pnpm 10.33.0，从本地缓存执行 `pnpm install --offline --frozen-lockfile` 干净安装成功。SQLite 内存库建表、写入和查询通过。MCP SDK 解析到 Zod 4.6.7，通过 `zod/v3` 兼容入口向 JSON Schema 转换成功。
- Debian Chromium 154 下对比 KaTeX 0.16.44 与 0.19.1 的 8 个公式（4 个行内、4 个块级），几何尺寸与基线的最大差值均为 0 px。新版 PDF 实际导出两遍均为 2 页，目录与字体嵌入检查通过，公式降级 0 次。未与旧版 PDF 比较。
- 按上述口径，`pnpm audit --prod` 共报 4 条，均为中危。4 个工作区构建及前后端类型检查均通过。
- shared、io、server 分别通过 3695、561、1114 项测试。client 首轮通过 1946 项、失败 4 项、跳过 3 项。修复后定向复测 4 项失败用例，均通过。
- 启用 Jing 后补跑校验，并使用独立数据库补测 WP6/WP8M 重启后重新打开文档，均通过。以上结果来自分批运行。
- Chromium 下验证了粘贴、保存后重载、插入公式后的节点选区、DOCX 中的 OMML、XML 导出、`.ses` 导出后再导入及 MCP 调用。

## 后续验收

- Windows 11 x64 修复前基线（`5ad323f`，Node.js 22.23.4、pnpm 10.33.0）：`pnpm dev` 前后端启动正常，`/api/system/info` 直连和经 Vite 代理均返回 200，SQLite 内存库读写及四个工作区构建通过。
- Windows 测试通过 7163 项、失败 7 项、跳过 153 项。6 项可复现，涉及 Vitest 入口启动（2）、MCP 祖先路径为文件时的错误映射（1）、子进程信号语义（2）和符号链接权限（1）。另 1 项清理临时目录时偶发 `EBUSY`，单独重跑通过。未与 `main` 对照，无法判断是否由依赖升级引入。修复后仍需在原生 Windows 上复测。
- macOS 试运行暂未发现异常。桌面版 Word 尚未目视验收公式排版，尤其需核对转换时出现 `mpadded` 警告的矩阵间距。

## 定向覆盖

父包固定旧版或限制在旧分支，常规刷新无法取到修复版。每次升级父包时逐条试删对应的 `pnpm.overrides`，刷新锁文件，用 `pnpm why -r <包名>` 和锁文件确认该路径消失或自然满足末列版本，复扫且对应回归通过后撤销。父版本变动会使旧规则失效。

在 Linux 下从各父包分别解析依赖，10 条实际版本均与覆盖值一致，表中各项兼容性检查均通过。

| 父包 | 受限依赖 → 覆盖版本 | 兼容性复查 | 自然解析撤销门槛 |
| --- | --- | --- | --- |
| @vivliostyle/cli@11.6.1 | semver 7.7.1 → 7.8.6 | CLI 版本范围判断 | ≥7.8.6 |
| @vivliostyle/cli@11.6.1 | dompurify 3.4.17 → 3.5.1 | HTML 清理与正常标记保留 | ≥3.5.1 |
| @vivliostyle/cli@11.6.1 | fast-xml-parser 5.12.0 → 5.12.1 | fast-xml-parser 解析、fast-xml-builder 序列化后再解析，属性与结构一致 | ≥5.12.1 |
| @vivliostyle/vfm@2.7.2 | valibot 1.2.0 → 1.4.2 | VFM 选项校验和 Markdown 转换 | ≥1.4.2 |
| @vivliostyle/vfm-internal-utils@1.0.1 | valibot 1.2.0 → 1.4.2 | 元素属性校验 | ≥1.4.2 |
| @vivliostyle/remark-footnote-dpub@1.0.1 | valibot 1.2.0 → 1.4.2 | DPUB 脚注选项与输出 | ≥1.4.2 |
| @vivliostyle/remark-footnote-gcpm@1.0.1 | valibot 1.2.0 → 1.4.2 | GCPM 脚注选项与输出 | ≥1.4.2 |
| @vivliostyle/remark-footnote-pandoc@1.0.1 | valibot 1.2.0 → 1.4.2 | Pandoc 脚注选项与输出 | ≥1.4.2 |
| remark-parse@8.0.3 | trim 0.0.1 → 0.0.3 | 去除首尾空白，解析 Markdown 加粗和列表 | ≥0.0.3 |
| refractor@3.6.0 | prismjs ~1.27.0 → 1.30.0 | JavaScript 代码高亮 | ≥1.30.0 |

## 剩余 30 条的处理

Vivliostyle CLI 属开发依赖，启用 PDF 导出时服务端会调用它。生产环境默认禁用 PDF。每次相关父包发布新版及恢复生产 PDF 前，按以下分组核对全部路径、复扫并复测。若仍无兼容修复，在 #149 记录原因并继续跟踪。

| 包及命中版本 | 条数与类别 | 上游限制、缓解及复查重点 |
| --- | --- | --- |
| tar 7.5.24 | 21 高、1 中，归档解析与元数据篡改、符号链接越界、解压挂起、崩溃及资源耗尽 | giget-core、node-gyp、pacote 限制 7.x。pacote 21 依赖 `tar.x(...)` 返回支持 `.on`、`.pipe` 的 Node 流，8.x 改用 Web Streams 且要求 Node ≥22，不能直接覆盖。只用可信归档和主题，待三条路径均支持 ≥8.0.2 后复测安装与导出。 |
| zod 3.25.76 | 1 高，校验时内存耗尽 | Puppeteer 经 chromium-bidi 17.0.2 依赖 3.x。仅连接受控浏览器，待支持 ≥4.6.6 后复测浏览器通信及 PDF，另核 MCP 仍解析到 4.x。 |
| glob 7.2.3、10.5.0、11.1.0、13.0.6、13.0.7 | 3 中，取消失效、忽略规则绕过与展开上限缺失 | TypeORM、Nest CLI、归档和印前工具等仍用旧分支。仅用受控目录及匹配规则，待父包支持 ≥14.0.6 后复测扫描、构建和归档。 |
| minimatch 9.0.9、10.2.4、10.2.6 | 2 中，匹配资源耗尽与转义偏差 | glob 和 TypeScript ESLint 等限制旧主版本。禁止将外部输入作为模式，待支持 ≥11.0.8 后复测匹配和排除规则。 |
| i18next 3.5.2 | 1 中，深度合并污染共享对象导致拒绝服务 | Viewer 经 i18next-ko 3.0.1 依赖 3.x。仅用随包语言资源，待适配层替换或支持 ≥26.3.4 后复测多语言界面。 |
| uuid 8.3.2 | 1 中，缓冲区边界 | press-ready 4.0.3 依赖 8.x。限制印前处理输入，待支持 ≥11.1.1 或替换组件后复测印前输出。 |

服务端运行时也有 `typeorm@0.3.31 → glob@10.5.0 → minimatch@9.0.9`。当前 `app.module.ts` 显式注册实体，未用外部模式发现实体。修改实体或迁移文件加载方式时需重新评估，并回归 SQLite 启动与读写。
