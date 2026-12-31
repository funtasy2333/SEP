# 标准表格真实浏览器回归

在仓库根目录安装 workspace 依赖后，先启动测试页面：

```sh
pnpm --filter @ses/client dev --host 127.0.0.1 --port 5175 --strictPort
```

另开终端运行 `pnpm --filter @ses/client test:table-layout`。需要本机可运行项目服务端依赖的 Playwright Chromium。可用 `SES_TEST_URL` 指向其他 Vite 地址下的 `/browser-tests/`，用 `SES_SCREENSHOT` 指定截图路径。

测试使用脱敏且仅保留布局相关字段的 15 列合并表结构，不连接或改写业务文档；检查不同正文宽度、跨列结构、名义列宽、鼠标拖拽以及超宽像素列的保留行为。超宽显式列宽仍可能超出正文，属于既有拖拽语义。


# 上下文工具与侧栏回归

以上述命令启动 Vite 后，运行 `pnpm --filter @ses/client test:context-shelf`。测试在真实编辑器中打开附录公式、版本与质量检查面板，验证工具并存、画布位置和侧栏按钮；使用拦截的内存文档，不连接业务文档。可通过 `SES_TEST_ORIGIN` 指定 Vite 地址，通过 `CHROMIUM_PATH` 指定系统 Chromium。

# 隔离验收

在仓库根目录执行，先安装冻结依赖。浏览器验收使用真实的本机回环端口承载模拟宿主和卡片，保留浏览器网络检查、沙箱及内容安全策略。请先退出占用 5173、13183 和 13186 的本机服务。

```sh
pnpm --filter @ses/server build
pnpm --filter @ses/client exec vite build
pnpm run test:persistence
pnpm --filter @ses/client test:mcp-app
```

- `test:persistence` 分别为 WP6、WP8M 创建空白 SQLite 库，保存后停止后端，在同一临时目录启动新进程核对文档、副本及版本。任何阶段跳过均会失败。
- `test:mcp-app` 可用 `CHROMIUM_PATH` 指定 Chrome 或 Chromium。覆盖编辑、引用、冲突、草稿、只读回退、重试和断线恢复。宿主实际授权需在对应客户端另行验收。
- 两项检查只在子进程确认端口绑定后写入合成数据，退出时清理临时库。无需设置局域网证书或更改本机数据库。

服务端角色测试使用 OpenSSL 命令行，在临时目录签发测试证书。运行 `pnpm --filter @ses/server lint:check` 可只读检查服务端非 spec 源码。
