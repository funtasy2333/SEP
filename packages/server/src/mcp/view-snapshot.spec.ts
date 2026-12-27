import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  SUPPORTED_PROTOCOL_VERSIONS,
  type ClientCapabilities,
} from '@modelcontextprotocol/sdk/types.js';
import { connectMcp } from '../test-support/mcp-test-client';
import { createTestApp } from '../test-support/test-app';
import {
  UI_EXTENSION,
  VIEW_MIME_TYPE,
  VIEW_RESOURCE_URI,
} from './view-resources';

const path = resolve(__dirname, '../../../../scripts/mcp/snapshot.json');
const uiCaps = {
  extensions: { [UI_EXTENSION]: { mimeTypes: [VIEW_MIME_TYPE] } },
};

async function capture(caps: ClientCapabilities, enabled: boolean) {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    SES_MCP_APPS: enabled ? '1' : '0',
  });
  try {
    const t = await createTestApp();
    try {
      const { client } = await connectMcp(t, undefined, caps);
      try {
        const capabilities = client.getServerCapabilities();
        const { tools } = await client.listTools();
        const resources = capabilities?.resources
          ? {
              resources: (await client.listResources()).resources,
              resourceTemplates: (await client.listResourceTemplates())
                .resourceTemplates,
              shell: await client.readResource({ uri: VIEW_RESOURCE_URI }),
            }
          : {};
        return {
          serverInfo: client.getServerVersion(),
          instructions: client.getInstructions(),
          profile: { capabilities, tools, ...resources },
        };
      } finally {
        await client.close();
      }
    } finally {
      await t.app.close();
    }
  } finally {
    env.restore();
  }
}

it('keeps offline discovery in sync with UI, text and disabled HTTP sessions', async () => {
  const { profile: ui, ...common } = await capture(uiCaps, true);
  const { profile: text, ...textCommon } = await capture({}, true);
  const { profile: disabled, ...disabledCommon } = await capture(uiCaps, false);
  expect(textCommon).toEqual(common);
  expect(disabledCommon).toEqual(common);
  expect(disabled).toEqual(text);
  expect(ui.shell).toBeDefined();
  const snapshot = {
    protocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
    ...common,
    ui,
    text,
    disabled,
  };
  if (process.env.SES_UPDATE_SNAPSHOT === '1') {
    writeFileSync(path, JSON.stringify(snapshot, null, 2) + '\n');
  }
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(snapshot);
});
