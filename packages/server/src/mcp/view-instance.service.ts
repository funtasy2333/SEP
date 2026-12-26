import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { renameSync, writeFileSync } from 'node:fs';
import { MCP_SERVER_INFO } from './mcp.constants';

@Injectable()
export class ViewInstanceService {
  readonly info = {
    ...MCP_SERVER_INFO,
    runId: randomUUID(),
    // Bump in tandem with the stdio reader for incompatible discovery changes.
    snapshotVersion: 1,
    appsEnabled: process.env.SES_MCP_APPS?.trim() !== '0',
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
