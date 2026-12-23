// Deliberately separate from probe.mjs. Bind explicitly only when the user starts it.
import { createServer } from 'node:http'
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<style>body{font:16px system-ui;background:#f0f7ff;color:#14334f;margin:12px}p{padding:6px;border:1px dashed #527a95}</style>
<strong>SES 测试稿 · 仅含示例文字</strong><p>第 1 条　设备宜定期检查。</p>
<small>选中文字或单击右键，检查外层卡片收到的事件。</small>
<script>
const notify = event => parent.postMessage({probe:'ses163',event},'*')
document.addEventListener('selectionchange',()=>{if(!getSelection().isCollapsed)notify('selection')})
document.addEventListener('contextmenu',()=>notify('menu'))
notify('ready')
</script></html>`
const server = createServer((req, res) => {
  if (
    !['127.0.0.1:5173', 'localhost:5173'].includes(req.headers.host) ||
    req.method !== 'GET' ||
    req.url !== '/__ses_probe__'
  )
    return res.writeHead(404).end()
  res
    .writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'",
    })
    .end(html)
})
server.on('error', (e) => {
  console.error(e.code)
  process.exitCode = 1
})
server.listen(5173, '127.0.0.1', () => console.error('SES fixture ready on 5173'))
