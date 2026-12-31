// 在同一个临时库上启动两次独立的服务进程。只在子进程确认绑定后才运行验收。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const main = fileURLToPath(new URL('../packages/server/dist/main.js', import.meta.url))
const host = '127.0.0.1'
const port = '13186'
const api = 'http://' + host + ':' + port

async function runPhase(suite, phase, root, cwd) {
  const server = spawn(process.execPath, [main], {
    cwd, stdio: ['ignore', 'pipe', 'inherit'],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: root,
      SES_LISTEN_HOST: host, PORT: port },
  })
  const exit = once(server, 'exit')
  const timeout = setTimeout(() => server.kill(), 60000)
  try {
    for await (const line of createInterface({ input: server.stdout })) {
      if (line !== 'SES Server running on ' + api) continue
      clearTimeout(timeout)
      server.stdout.resume()
      const report = join(root, phase + '.json')
      const test = spawn(process.execPath, [
        process.env.npm_execpath, '--filter', '@ses/client', 'exec', 'vitest', 'run',
        '--reporter=default', '--reporter=json', '--outputFile.json=' + report,
        'src/extensions/' + suite.toLowerCase() + 'Persistence.acceptance.test.ts',
      ], {
        stdio: 'inherit',
        env: {
          ...process.env,
          [suite + '_API_URL']: api + '/api',
          [suite + '_EVIDENCE_FILE']: join(root, 'evidence.json'),
          [suite + '_ACCEPTANCE_PHASE']: phase,
        },
      })
      const [code] = await once(test, 'exit')
      assert.equal(code, 0, suite + ' ' + phase)
      const result = JSON.parse(await readFile(report, 'utf8'))
      assert.equal(result.numPassedTests, 1, suite + ' ' + phase + ' must run')
      assert.equal(result.numPendingTests, 0)
      return
    }
    throw new Error('无法启动隔离验收服务，请检查构建及端口 ' + port)
  } finally {
    clearTimeout(timeout)
    server.kill()
    await exit
  }
}

for (const suite of ['WP6', 'WP8M']) {
  const root = await mkdtemp(join(tmpdir(), 'ses-acceptance-'))
  try {
    // 服务相对 cwd 读取 ../../.env，数据和环境文件都限定在本次临时目录内。
    const cwd = join(root, 'packages', 'server')
    await mkdir(cwd, { recursive: true })
    for (const phase of ['prepare', 'reopen']) await runPhase(suite, phase, root, cwd)
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}
