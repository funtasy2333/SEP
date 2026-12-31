import { once } from 'node:events';
import { get, type ClientRequest } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import type { ViewResult } from '@ses/shared';
import type { DocumentChangeEvent } from '../document/document-events.service';
import { connectMcp, TEST_CLIENT_INFO } from '../test-support/mcp-test-client';
import { chapter, doc, para } from '../test-support/sample-documents';
import { createTestApp } from '../test-support/test-app';
import { UI_EXTENSION, VIEW_MIME_TYPE } from './view-resources';

it('one user action yields one AI version and a recoverable document', async () => {
  jest.replaceProperty(process, 'env', { ...process.env, SES_MCP_APPS: '1' });
  const t = await createTestApp();
  const content = (sentence: string) =>
    doc(chapter('ch1', '范围', para('p1', sentence)));
  const streams: ClientRequest[] = [];
  let close: (() => Promise<void>) | undefined;
  try {
    const mcp = await connectMcp(t, undefined, {
      extensions: { [UI_EXTENSION]: { mimeTypes: [VIEW_MIME_TYPE] } },
    });
    close = () => mcp.close();
    const initial = await t.documents.create({
      title: '验收稿',
      meta: { titleCn: '验收稿', standardType: 'group' },
      stage: 'working_draft',
      content: { ...content('设备宜在室内使用。') },
    });
    const documentId = initial.id;
    const path = '/api/documents/' + documentId;
    const open = async (nodeId?: string) => {
      const result = await mcp.call('open_document_view', {
        documentId,
        nodeId,
      });
      expect(result.isError).toBe(false);
      return result.structured as ViewResult;
    };
    const baseline = t.events.subscriberCount(documentId);
    for (let i = 0; i < 2; i++) {
      expect(await open('p1')).toMatchObject({
        uid: initial.uid,
        revision: initial.revision,
        nodeId: 'p1',
      });
      // 直接管理 SSE 连接，避免 fetch 取消流后补建空闲连接，拖慢 app.close()。
      const stream = get(t.url + path + '/events', { agent: false });
      streams.push(stream);
      await once(stream, 'response');
    }
    expect(t.events.subscriberCount(documentId)).toBe(baseline + 2);
    streams[0].destroy();
    const changes: DocumentChangeEvent[] = [];
    const monitor = t.events
      .events(documentId)
      .subscribe((event) => changes.push(event));
    try {
      const saved = await t.http
        .put(path)
        .set('X-SES-Document-Uid', initial.uid!)
        .send({
          baseRevision: initial.revision,
          content: content('设备应在室内使用。'),
        })
        .expect(200);
      const { revision } = saved.body as { revision: number };
      expect(revision).toBe(initial.revision + 1);
      const applied = await mcp.call('apply_operations', {
        documentId,
        baseRevision: revision,
        operations: [
          { op: 'replace', nodeId: 'p1', content: ['设备应在室内安全使用。'] },
        ],
      });
      expect(applied.isError).toBe(false);
      const after = await open();
      expect(after.revision).toBe(initial.revision + 2);
      expect(await open()).toEqual(after);
      expect(changes.map((e) => [e.source, e.revision])).toEqual([
        ['human', revision],
        ['ai', after.revision],
      ]);
      const aiVersions = await t.versions.findByDocument(documentId);
      expect(aiVersions).toHaveLength(1);
      expect(aiVersions[0]).toMatchObject({
        source: 'ai',
        client: TEST_CLIENT_INFO.name,
      });
      expect((await t.http.get(path).expect(200)).text).toContain(
        '设备应在室内安全使用。',
      );
    } finally {
      monitor.unsubscribe();
    }
    streams[1].destroy();
    for (
      let i = 0;
      i < 100 && t.events.subscriberCount(documentId) !== baseline;
      i++
    )
      await delay(10);
    expect(t.events.subscriberCount(documentId)).toBe(baseline);
  } finally {
    try {
      for (const stream of streams) stream.destroy();
      await close?.();
    } finally {
      jest.restoreAllMocks();
      await t.app.close();
    }
  }
});
