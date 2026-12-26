import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { renameSync, writeFileSync } from 'node:fs';
import { MCP_SERVER_INFO } from './mcp.constants';

// 仅返回固定回环地址族。外部编辑器地址保留原有 HTTP 行为，不交给启动器探测。
function editorFamily(): 4 | 6 | undefined {
  const base = process.env.SES_EDITOR_BASE_URL?.trim();
  if (!base || !URL.canParse(base)) return;
  const { origin } = new URL(base);
  if (origin === 'http://127.0.0.1:5173') return 4;
  if (origin === 'http://[::1]:5173') return 6;
}

@Injectable()
export class ViewInstanceService {
  readonly info = {
    ...MCP_SERVER_INFO,
    runId: randomUUID(),
    // Bump in tandem with the stdio reader for incompatible discovery changes.
    snapshotVersion: 1,
    appsEnabled: process.env.SES_MCP_APPS?.trim() !== '0',
    editorFamily: editorFamily(),
    portable: !!process.env.SES_CLIENT_DIST?.trim(),
  };

  constructor() {
    const file = process.env.SES_MCP_INSTANCE_FILE;
    if (!file) return; // Standalone HTTP without a local launcher.
    const temporary = file + '.' + this.info.runId;
    writeFileSync(temporary, this.info.runId, { flag: 'wx', mode: 0o600 });
    renameSync(temporary, file);
  }
}
