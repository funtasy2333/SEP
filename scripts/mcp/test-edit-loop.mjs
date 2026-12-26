// #163 C 的本机验收入口。只在独立临时目录运行已构建的 SES，不修改现有服务或客户端配置。
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const host = '127.0.0.1'
const api = 'http://' + host + ':13183'
const editor = 'http://' + host + ':5173'
const server = fileURLToPath(new URL('../../packages/server/dist/main.js', import.meta.url))
const client = fileURLToPath(new URL('../../packages/client/dist/', import.meta.url))

async function ensureFree(port) {
  const probe = createServer()
  probe.listen(port, host)
  try {
    await once(probe, 'listening')
  } catch (error) {
    throw new Error('无法使用本机端口 ' + port + '，请检查已有服务。', { cause: error })
  }
  probe.close()
  await once(probe, 'close')
}

async function seed() {
  const title = 'SES C 编辑闭环隔离测试稿'
  const response = await fetch(api + '/api/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    body: JSON.stringify({
      title, stage: 'working_draft', meta: { titleCn: title, standardType: 'group' },
      content: { type: 'doc', content: [
        { type: 'chapter', attrs: { nodeId: 'ch1', secType: 'scope' }, content: [
          { type: 'chapterTitle', content: [{ type: 'text', text: '范围' }] },
          { type: 'stdParagraph', attrs: { nodeId: 'p1' }, content: [{ type: 'text', text: '设备宜在室内使用。' }] },
        ] },
      ] },
    }),
  })
  if (response.status !== 201) throw new Error('无法建立隔离测试稿，HTTP ' + response.status)
  const doc = await response.json()
  if (doc.id !== 1 || doc.revision !== 0) throw new Error('测试文档初始版本异常')
  console.log('测试服务已就绪，按 Ctrl+C 退出。')
  console.log('Streamable HTTP', api + '/mcp')
  console.log('请只调用 ses_edit_test 的 open_document_view 一次，参数 documentId=1、nodeId="p1"，展示卡片，不修改文档。')
}

async function main() {
  await Promise.all([access(server), access(join(client, 'index.html'))])
  await ensureFree(5173)
  await ensureFree(13183)
  const cwd = await mkdtemp(join(tmpdir(), 'ses-edit-loop-'))
  console.log('隔离测试目录', cwd)
  const child = spawn(process.execPath, [server], {
    cwd,
    env: {
      ...process.env, SES_CLIENT_DIST: client, SES_LISTEN_HOST: host,
      SES_EDITOR_BASE_URL: editor, SES_MCP_APPS: '1', PORT: '13183',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const stop = () => child.kill()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  const exit = once(child, 'exit')
  let ready = false
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      // main.js 在 API 和编辑器均监听成功后才打印此行，端口冲突时不得写入别的实例。
      if (!ready && line.startsWith('SES Server running on ' + api)) {
        await seed()
        ready = true
      } else if (ready) console.log(line)
    }
    const [code] = await exit
    if (!ready || code) throw new Error('测试服务已异常退出，请检查构建和端口。')
  } finally {
    if (child.exitCode === null && child.signalCode === null) stop()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
