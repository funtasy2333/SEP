// Local desktop helper. Does not inspect or modify Codex settings.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

const probe = fileURLToPath(new URL('./probe.mjs', import.meta.url))
const fixture = fileURLToPath(new URL('./fixture.mjs', import.meta.url))
const children = []
function shutdown() {
  for (const child of children) if (child.exitCode === null && !child.signalCode) child.kill()
}
process.on('exit', shutdown)
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, shutdown)

async function start(file, args, expected) {
  const child = spawn(process.execPath, [file, ...args], { stdio: ['ignore', 'inherit', 'pipe'] })
  children.push(child)
  child.once('exit', (code) => {
    if (code) process.exitCode = 1
    shutdown()
  })
  const lines = createInterface({ input: child.stderr })
  lines.on('line', (msg) => console.error(msg))
  const [line] = await Promise.race([once(lines, 'line'), once(child, 'exit')])
  if (line !== expected) throw new Error('启动失败，请检查 5173 和 3100 是否空闲。')
}
await start(fixture, [], 'SES fixture ready on 5173')
await start(probe, ['--transport', 'http'], 'http://127.0.0.1:3100/mcp')
console.log(`
仅限本机。不会改动 Codex 设置。保持本窗口运行，按 Ctrl+C 退出。
请一次只添加一项，测试后删除对应配置。可直接使用以下 TOML：

[mcp_servers.ses_probe_stdio]
command = ${JSON.stringify(process.execPath)}
args = [${JSON.stringify(probe)}, "--transport", "stdio"]

[mcp_servers.ses_probe_http]
url = "http://127.0.0.1:3100/mcp"

在新的 Codex 测试会话中输入：
请仅调用一次 ses_probe 工具，在对话中展示返回的页面。如果只得到文本，请列出 uiDeclared 和 htmlDeclared 值。不要调用其他工具，也不要另外打开浏览器。
`)
