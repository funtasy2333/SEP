import { TOOL_DEFINITIONS } from './mcp-tool-definitions';
import {
  readViewResource,
  toolsForClient,
  UI_EXTENSION,
  VIEW_MIME_TYPE,
  VIEW_PREVIEW_TOOL,
  VIEW_SESSION_TOOL,
  VIEW_RESOURCE_URI,
} from './view-resources';

const uiCapabilities = {
  extensions: { [UI_EXTENSION]: { mimeTypes: [VIEW_MIME_TYPE] } },
};

describe('MCP App resources', () => {
  it('only the view tool attaches a local shell', async () => {
    const tools = toolsForClient(uiCapabilities, true);
    const uiTools = tools.filter((tool) => {
      const ui = tool._meta?.ui;
      return ui && typeof ui === 'object' && 'resourceUri' in ui;
    });
    expect(uiTools.map((tool) => tool.name)).toEqual(['open_document_view']);
    expect(uiTools[0]._meta?.ui).toEqual({
      resourceUri: VIEW_RESOURCE_URI,
      visibility: ['model'],
    });
    for (const tool of tools.filter((item) => item !== uiTools[0])) {
      expect(tool._meta?.ui).toEqual({
        visibility: [
          [VIEW_PREVIEW_TOOL, VIEW_SESSION_TOOL].includes(tool.name)
            ? 'app'
            : 'model',
        ],
      });
    }

    const { contents } = await readViewResource(VIEW_RESOURCE_URI, 'test');
    expect(contents).toHaveLength(1);
    const [shell] = contents;
    expect(shell).toMatchObject({
      uri: VIEW_RESOURCE_URI,
      mimeType: 'text/html;profile=mcp-app',
      _meta: {
        ui: {
          csp: {
            frameDomains: ['http://localhost:5173', 'http://127.0.0.1:5173'],
            connectDomains: ['http://localhost:5173', 'http://127.0.0.1:5173'],
          },
          permissions: { clipboardWrite: {} },
        },
      },
    });
    if (!('text' in shell)) throw new Error('Expected a text resource');
    const html = shell.text;
    expect(Buffer.byteLength(html)).toBeLessThan(256000);
    expect(html).toMatch(/<script>/i);
    expect(html).toMatch(/<style>/i);
    expect(html).not.toMatch(/<(?:script|link)[^>]+(?:src|href)\s*=/i);
  });

  it.each([
    {},
    { extensions: { [UI_EXTENSION]: { mimeTypes: ['text/html'] } } },
    { extensions: { [UI_EXTENSION]: { mimeTypes: VIEW_MIME_TYPE } } },
  ])('keeps the original tool list for unsupported capabilities %#', (caps) => {
    expect(toolsForClient(caps, true)).toEqual(TOOL_DEFINITIONS);
  });

  it('restores the original tool list with the feature disabled', () => {
    expect(toolsForClient(uiCapabilities, false)).toEqual(TOOL_DEFINITIONS);
  });

  it('does not share tool definitions or schemas across sessions', () => {
    const tools = toolsForClient(uiCapabilities, true);
    tools[0].inputSchema.properties = {};
    tools[0]._meta = {};

    const next = toolsForClient(uiCapabilities, true);
    expect(next[0].inputSchema).toEqual(TOOL_DEFINITIONS[0].inputSchema);
    expect(next[0]._meta?.ui).toEqual({ visibility: ['model'] });
  });

  it.each([
    `${VIEW_RESOURCE_URI}?extra=1`,
    'ses://view-session/1',
    'ses://document-preview/1',
  ])('returns resource not found for %s', async (uri) => {
    await expect(readViewResource(uri, 'test')).rejects.toMatchObject({
      code: -32002,
    });
  });
});
