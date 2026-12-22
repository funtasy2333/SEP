import { get as httpGet, type ClientRequest, type IncomingMessage } from 'node:http';
import { getBuiltinTemplate, type PMJsonNode } from '@ses/shared';
import { readZipEntries } from '../export/__fixtures__/read-zip';
import { createTestApp, type TestApp } from '../test-support/test-app';

const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function openSseStream(
  baseUrl: string,
  path: string,
): Promise<{
  req: ClientRequest;
  res: IncomingMessage;
  events: Array<{ event: string; data: string }>;
  close: () => void;
}> {
  return new Promise((resolve, reject) => {
    const req = httpGet(`${baseUrl}${path}`, (res) => {
      const events: Array<{ event: string; data: string }> = [];
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk;
        let idx = buffer.indexOf('\n\n');
        while (idx >= 0) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          let eventName = 'message';
          let data = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            else if (line.startsWith('data:')) data = line.slice(5).trim();
          }
          if (data) events.push({ event: eventName, data });
          idx = buffer.indexOf('\n\n');
        }
      });
      resolve({
        req,
        res,
        events,
        close: () => {
          res.destroy();
          req.destroy();
        },
      });
    });
    req.on('error', reject);
  });
}

async function waitFor<T>(predicate: () => T | undefined, timeoutMs = 2000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = predicate();
    if (found !== undefined) return found;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('Timed out waiting for condition');
}

function makeDocContent(bodyText = '保留的正文条款内容', forewordText = '保留的自定义前言。'): PMJsonNode {
  return {
    type: 'doc',
    content: [
      {
        type: 'coverPage',
        attrs: {
          standardType: 'national',
          standardNo: 'GB/T XXXXX—XXXX',
          titleCn: '已有标准文件',
          issuer: '既有发布单位',
        },
        content: [{ type: 'paragraph' }],
      },
      {
        type: 'foreword',
        content: [
          {
            type: 'paragraph',
            attrs: { nodeId: 'fw-keep-1' },
            content: [{ type: 'text', text: forewordText }],
          },
        ],
      },
      {
        type: 'chapter',
        attrs: { number: '1', nodeId: 'ch-keep-1' },
        content: [
          { type: 'chapterTitle', attrs: { nodeId: 'cht-keep-1' }, content: [{ type: 'text', text: '范围' }] },
          {
            type: 'stdParagraph',
            attrs: { nodeId: 'p-keep-1' },
            content: [{ type: 'text', text: bodyText }],
          },
        ],
      },
    ],
  };
}

describe('POST /api/documents/:id/apply-template', () => {
  let t: TestApp;
  const openStreams: Array<() => void> = [];

  beforeEach(async () => {
    t = await createTestApp({ heartbeatMs: 40 });
  });

  afterEach(async () => {
    for (const close of openStreams.splice(0)) close();
    await t.app.close();
  });

  async function createCustomGroupTemplate() {
    const res = await t.http
      .post('/api/templates')
      .send({
        name: '协会定制团体模板',
        baseType: 'group',
        defaultMeta: {
          stdPrefix: 'T/CISA',
          issuer: '模板协会',
          icsCode: '35.240.99',
          technicalCommittee: '协会标准化委员会',
          coverDesignation: '中国某协会团体标准',
        },
        coverLayout: {
          logo: {
            dataUrl: PNG_DATA_URL,
            position: 'replace_mark',
            widthMm: 30,
            heightMm: 15,
          },
          notice: {
            text: '协会内部专属声明',
            position: 'above_dates',
          },
          backCover: {
            enabled: true,
            title: '版权信息',
            copyrightNotice: '© 2026 CISA 版权所有',
          },
          watermark: {
            enabled: true,
            kind: 'text',
            frequency: 'every',
            text: '协会草案水印',
          },
        },
      })
      .expect(201);
    return res.body as { id: number; uid: string; name: string };
  }

  async function createTestDocument(overrides: Record<string, unknown> = {}) {
    const res = await t.http
      .post('/api/documents')
      .send({
        title: '已有标准文件',
        stage: 'working_draft',
        meta: {
          standardType: 'national',
          standardNo: 'GB/T XXXXX—XXXX',
          titleCn: '已有标准文件',
          issuer: '既有发布单位',
          icsCode: '',
          ...(overrides.meta as Record<string, unknown> | undefined),
        },
        content: overrides.content ?? makeDocContent(),
      })
      .expect(201);
    return res.body as { id: number; revision: number };
  }

  it('applies custom template, preserves body/foreword, broadcasts human event, exports DOCX/HTML/.ses, and clears layout when reverting to builtin', async () => {
    const tpl = await createCustomGroupTemplate();
    const doc = await createTestDocument();
    const stream = await openSseStream(t.url, `/api/documents/${doc.id}/events`);
    openStreams.push(stream.close);
    await new Promise((r) => setTimeout(r, 40));

    const applied = await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: doc.revision, templateId: tpl.id, metaMode: 'fill_empty' })
      .expect(200);

    expect(applied.body).toMatchObject({
      documentId: doc.id,
      revision: 1,
      title: '已有标准文件',
      appliedTemplate: {
        id: tpl.id,
        uid: tpl.uid,
        name: tpl.name,
        baseType: 'group',
        readonly: false,
      },
    });
    expect(applied.body.meta).toMatchObject({
      titleCn: '已有标准文件',
      standardType: 'group',
      standardNo: 'T/CISA XXXXX—XXXX',
      issuer: '既有发布单位',
      icsCode: '35.240.99',
      technicalCommittee: '协会标准化委员会',
      coverDesignation: '中国某协会团体标准',
      sourceTemplateUid: tpl.uid,
      sourceTemplateName: tpl.name,
    });
    expect(applied.body.meta.coverLayout?.notice?.text).toBe('协会内部专属声明');
    expect(applied.body.updatedFields).toEqual(
      expect.arrayContaining(['standardType', 'standardNo', 'icsCode', 'sourceTemplateUid', 'coverLayout']),
    );

    const sseEvent = await waitFor(() =>
      stream.events
        .map((e) => ({ event: e.event, payload: JSON.parse(e.data) as { revision: number; source: string } }))
        .find((e) => e.event === 'document-changed' && e.payload.revision === 1),
    );
    expect(sseEvent.payload.source).toBe('human');

    // Verify DOCX export contains custom template layout and keeps body/foreword
    const docxRes = await t.http
      .get(`/api/documents/${doc.id}/export/docx`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const docxEntries = readZipEntries(docxRes.body as Buffer);
    const docxXml = docxEntries.get('word/document.xml')!.toString('utf8');
    expect(docxXml).toContain('协会内部专属声明');
    expect(docxXml).toContain('© 2026 CISA 版权所有');
    expect(docxXml).toContain('保留的自定义前言。');
    expect(docxXml).toContain('保留的正文条款内容');
    expect([...docxEntries.keys()].some((k) => k.startsWith('word/media/') && k.endsWith('.png'))).toBe(true);

    // Verify HTML export preserves body/foreword and reflects updated cover metadata
    const htmlRes = await t.http.get(`/api/documents/${doc.id}/export/html`).expect(200);
    expect(htmlRes.text).toContain('T/CISA XXXXX—XXXX');
    expect(htmlRes.text).toContain('保留的自定义前言。');
    expect(htmlRes.text).toContain('保留的正文条款内容');

    // Verify .ses export carries sourceTemplateUid & coverLayout
    const sesRes = await t.http.get(`/api/documents/${doc.id}/export/ses`).expect(200);
    const sesPkg = JSON.parse(sesRes.text) as { document: { meta: Record<string, unknown>; content: unknown } };
    expect(sesPkg.document.meta.sourceTemplateUid).toBe(tpl.uid);
    expect((sesPkg.document.meta.coverLayout as { notice?: { text?: string } })?.notice?.text).toBe('协会内部专属声明');
    expect(JSON.stringify(sesPkg.document.content)).toContain('p-keep-1');
    expect(JSON.stringify(sesPkg.document.content)).toContain('fw-keep-1');

    // Switch back to builtin:national default template -> clears coverLayout with NO residue
    const builtinNational = getBuiltinTemplate('builtin:national')!;
    const reverted = await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: 1, templateId: 'builtin:national' })
      .expect(200);
    expect(reverted.body.revision).toBe(2);
    expect(reverted.body.meta.coverLayout).toBeUndefined();
    expect(reverted.body.meta.sourceTemplateUid).toBe(builtinNational.uid);
    expect(reverted.body.meta.standardType).toBe('national');
    expect(reverted.body.meta.standardNo).toBe('GB/T XXXXX—XXXX');

    const docxAfter = await t.http
      .get(`/api/documents/${doc.id}/export/docx`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const entriesAfter = readZipEntries(docxAfter.body as Buffer);
    const xmlAfter = entriesAfter.get('word/document.xml')!.toString('utf8');
    expect(xmlAfter).not.toContain('协会内部专属声明');
    expect(xmlAfter).not.toContain('© 2026 CISA 版权所有');
    expect(xmlAfter).toContain('保留的自定义前言。');
    expect(xmlAfter).toContain('保留的正文条款内容');

    const sesAfterRes = await t.http.get(`/api/documents/${doc.id}/export/ses`).expect(200);
    const sesAfter = JSON.parse(sesAfterRes.text) as { document: { meta: Record<string, unknown> } };
    expect(sesAfter.document.meta.coverLayout).toBeUndefined();
    expect(sesAfter.document.meta.sourceTemplateUid).toBe(builtinNational.uid);
  });

  it('supports layout_only and overwrite metaMode and never overwrites titleCn', async () => {
    const tpl = await createCustomGroupTemplate();
    const doc = await createTestDocument();

    const layoutOnly = await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: doc.revision, templateId: tpl.uid, metaMode: 'layout_only' })
      .expect(200);
    expect(layoutOnly.body.meta.issuer).toBe('既有发布单位');
    expect(layoutOnly.body.meta.icsCode).toBe('');
    expect(layoutOnly.body.meta.standardNo).toBe('GB/T XXXXX—XXXX');
    expect(layoutOnly.body.meta.coverLayout?.notice?.text).toBe('协会内部专属声明');

    const overwritten = await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: layoutOnly.body.revision, templateId: tpl.id, metaMode: 'overwrite' })
      .expect(200);
    expect(overwritten.body.meta.titleCn).toBe('已有标准文件');
    expect(overwritten.body.meta.issuer).toBe('模板协会');
    expect(overwritten.body.meta.icsCode).toBe('35.240.99');
    expect(overwritten.body.meta.standardNo).toBe('T/CISA XXXXX—XXXX');
  });

  it('handles 428, 409 revision conflict, 409 archived, 404 missing template/doc, and 400 invalid metaMode', async () => {
    const tpl = await createCustomGroupTemplate();
    const doc = await createTestDocument();

    await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ templateId: tpl.id })
      .expect(428);

    await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: doc.revision, templateId: tpl.id, metaMode: 'invalid' })
      .expect(400);

    await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: 99, templateId: tpl.id })
      .expect(409)
      .expect((res) => {
        expect(res.body.revision).toBe(0);
      });

    await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: 0, templateId: 'non-existent-template' })
      .expect(404);

    await t.http
      .post('/api/documents/99999/apply-template')
      .send({ baseRevision: 0, templateId: 'builtin:group' })
      .expect(404);

    await t.http.post(`/api/documents/${doc.id}/archive`).expect(200);
    await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: 1, templateId: tpl.id })
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('document-archived');
      });
  });

  it('auto-downgrades replace_mark when a national custom template is forced via DB row', async () => {
    const doc = await createTestDocument();
    const tpl = await t.templates.create({
      name: '国标含徽标模板',
      baseType: 'national',
      coverLayout: {
        logo: {
          dataUrl: PNG_DATA_URL,
          position: 'top_left',
          widthMm: 24,
          heightMm: 12,
        },
      },
    });
    // Force legacy replace_mark in DB to verify applyTemplateToDocument downgrade guard
    await t.dataSource.query(
      'UPDATE templates SET coverLayout = ? WHERE id = ?',
      [
        JSON.stringify({
          logo: { dataUrl: PNG_DATA_URL, position: 'replace_mark', widthMm: 24, heightMm: 12 },
          topRightMark: { mode: 'hidden' },
        }),
        tpl.id,
      ],
    );

    const res = await t.http
      .post(`/api/documents/${doc.id}/apply-template`)
      .send({ baseRevision: doc.revision, templateId: tpl.id })
      .expect(200);
    expect(res.body.coverLayoutDowngraded).toBe(true);
    expect(res.body.meta.coverLayout?.logo?.position).toBe('top_left');
    expect(res.body.meta.coverLayout?.topRightMark).toBeUndefined();
  });

  it('resolves legacy cover metadata before fill_empty and overwrite merges', async () => {
    const tpl = await t.templates.create({
      name: '兼容旧文档模板',
      baseType: 'group',
      defaultMeta: {
        stdPrefix: 'T/NEW',
        issuer: '模板发布单位',
        icsCode: '99.999',
        proposer: '模板提出单位',
      },
    });

    // 1. Legacy document: DB meta omits standardNo/issuer/icsCode, values live only in coverPage.attrs
    const docFormal = await createTestDocument();
    const formalContent = makeDocContent();
    formalContent.content![0]!.attrs = {
      standardType: 'industry',
      standardNo: 'HG/T 1000—2020',
      titleCn: '旧文档正式编号',
      issuer: '旧发布单位',
      icsCode: '35.240',
    };
    await t.dataSource.query('UPDATE documents SET meta = ?, content = ? WHERE id = ?', [
      JSON.stringify({ standardType: 'industry', titleCn: '旧文档正式编号' }),
      JSON.stringify(formalContent),
      docFormal.id,
    ]);

    const formalRes = await t.http
      .post(`/api/documents/${docFormal.id}/apply-template`)
      .send({ baseRevision: docFormal.revision, templateId: tpl.id, metaMode: 'fill_empty' })
      .expect(200);

    expect(formalRes.body.meta).toMatchObject({
      standardType: 'group',
      standardNo: 'HG/T 1000—2020',
      issuer: '旧发布单位',
      icsCode: '35.240',
      proposer: '模板提出单位',
    });
    expect(formalRes.body.updatedFields).not.toContain('standardNo');
    expect(formalRes.body.updatedFields).not.toContain('issuer');
    expect(formalRes.body.updatedFields).not.toContain('icsCode');
    const formalSavedDoc = await t.http.get(`/api/documents/${docFormal.id}`).expect(200);
    const formalCover = (formalSavedDoc.body.content.content as PMJsonNode[]).find((n) => n.type === 'coverPage');
    expect(formalCover?.attrs).toMatchObject({
      standardNo: 'HG/T 1000—2020',
      issuer: '旧发布单位',
      icsCode: '35.240',
      proposer: '模板提出单位',
    });

    // 2. Legacy placeholder standardNo in coverPage.attrs -> replaced with template prefix
    const docPlaceholder = await createTestDocument();
    const placeholderContent = makeDocContent();
    placeholderContent.content![0]!.attrs = {
      standardType: 'national',
      standardNo: 'GB/T XXXXX—XXXX',
      titleCn: '旧占位编号文档',
    };
    await t.dataSource.query('UPDATE documents SET meta = ?, content = ? WHERE id = ?', [
      JSON.stringify({ standardType: 'national', titleCn: '旧占位编号文档' }),
      JSON.stringify(placeholderContent),
      docPlaceholder.id,
    ]);
    const placeholderRes = await t.http
      .post(`/api/documents/${docPlaceholder.id}/apply-template`)
      .send({ baseRevision: docPlaceholder.revision, templateId: tpl.id, metaMode: 'fill_empty' })
      .expect(200);
    expect(placeholderRes.body.meta.standardNo).toBe('T/NEW XXXXX—XXXX');

    // 3. Explicit empty string in DB meta wins over stale coverPage.attrs -> filled by template
    const docCleared = await createTestDocument();
    const clearedContent = makeDocContent();
    clearedContent.content![0]!.attrs = {
      standardType: 'national',
      standardNo: 'GB/T 888—2020',
      titleCn: '显式清空字段文档',
      issuer: '旧单位',
    };
    await t.dataSource.query('UPDATE documents SET meta = ?, content = ? WHERE id = ?', [
      JSON.stringify({ standardType: 'national', titleCn: '显式清空字段文档', issuer: '' }),
      JSON.stringify(clearedContent),
      docCleared.id,
    ]);
    const clearedRes = await t.http
      .post(`/api/documents/${docCleared.id}/apply-template`)
      .send({ baseRevision: docCleared.revision, templateId: tpl.id, metaMode: 'fill_empty' })
      .expect(200);
    expect(clearedRes.body.meta.standardNo).toBe('GB/T 888—2020');
    expect(clearedRes.body.meta.issuer).toBe('模板发布单位');

    // 4. overwrite mode replaces legacy cover issuer & standardNo when template defines them
    const tplWithStdNo = await t.templates.create({
      name: '带编号覆盖模板',
      baseType: 'group',
      defaultMeta: {
        standardNo: 'T/OVR 001—2026',
        issuer: '覆盖发布单位',
      },
    });
    const docOverwrite = await createTestDocument();
    await t.dataSource.query('UPDATE documents SET meta = ?, content = ? WHERE id = ?', [
      JSON.stringify({ standardType: 'industry', titleCn: '覆盖模式旧文档' }),
      JSON.stringify(formalContent),
      docOverwrite.id,
    ]);
    const overwriteRes = await t.http
      .post(`/api/documents/${docOverwrite.id}/apply-template`)
      .send({ baseRevision: docOverwrite.revision, templateId: tplWithStdNo.id, metaMode: 'overwrite' })
      .expect(200);
    expect(overwriteRes.body.meta.standardNo).toBe('T/OVR 001—2026');
    expect(overwriteRes.body.meta.issuer).toBe('覆盖发布单位');
  });
});
