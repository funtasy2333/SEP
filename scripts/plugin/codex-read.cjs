'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createInterface } = require('node:readline');

const root = path.resolve(__dirname, '../..');

test('Codex plugin/read discovers all skills and only the ses MCP server', { timeout: 30000 }, async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ses-codex-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const child = spawn('codex', ['app-server'], {
    cwd: home, timeout: 20000,
    env: { ...process.env, CODEX_HOME: home, RUST_LOG: 'warn' },
  });
  let logs = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { logs += chunk; });
  const closed = new Promise(resolve => child.once('close', resolve));
  const lines = createInterface({ input: child.stdout });
  const send = msg => child.stdin.write(JSON.stringify(msg) + '\n');
  try {
    await once(child, 'spawn');
    send({ id: 1, method: 'initialize', params: {
      clientInfo: { name: 'ses-plugin-test', version: '1' },
      capabilities: { experimentalApi: true },
    } });
    for await (const line of lines) {
      const { id, result, error } = JSON.parse(line);
      if (error) assert.fail(error.message + '\n' + logs);
      if (id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'plugin/read', params: {
          marketplacePath: path.join(root, '.agents/plugins/marketplace.json'),
          pluginName: 'ses-standard-expert',
        } });
      } else if (id === 2) {
        assert.deepEqual(result.plugin.mcpServers, ['ses']);
        assert.deepEqual(result.plugin.skills.map(skill => skill.name.split(':').pop()).sort(), [
          'doc-format-review', 'ses-editor', 'standard-editor', 'standard-expert',
          'standard-review', 'standard-review-trainer', 'standard-system-construct',
        ]);
        return;
      }
    }
    assert.fail('Codex exited before plugin/read completed. ' + logs);
  } finally {
    child.kill();
    await closed;
  }
});
