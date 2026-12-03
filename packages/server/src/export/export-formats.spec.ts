import { readFileSync } from 'fs';
import { join } from 'path';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  buildPdfExportRequest,
  buildXml46687Package,
  exportSemanticHtml,
  exportSemanticJson,
  synchronizeCoverMetadata,
} from '@ses/io';
import {
  irMetaFromDocumentMeta,
  type CoverLayoutConfig,
  type DocumentMeta,
  type PMJsonNode,
} from '@ses/shared';
import request from 'supertest';
import { ConvertService } from '../convert/convert.service';
import { DocumentEntity } from '../document/document.entity';
import { DocumentModule } from '../document/document.module';
import { validateContent } from '../editor-schema/editor-schema';
import { TemplateEntity } from '../template/template.entity';
import { VersionEntity } from '../version/version.entity';
import { readZipEntries } from './__fixtures__/read-zip';
import {
  CONTENT_DISPOSITION_MAX_LENGTH,
  WARNING_COUNT_HEADER,
  WARNINGS_HEADER,
  type ExportWarning,
} from './export-http';
import { EXTERNAL_IMAGE_REJECTED_MESSAGE } from './external-images';
import { ExportModule } from './export.module';

// Keep the dormant pipeline contract covered while the production feature is paused.
// pdf-disabled.spec.ts independently tests the real disabled default.
jest.mock('@ses/shared', () => ({
  ...jest.requireActual('@ses/shared'),
  PDF_EXPORT_ENABLED: true,
}));

/**
 * PDF / HTML / 语义 JSON 导出接口。夹具与 export.spec.ts 的 DOCX 用例相同（standard-document.json，
 * 编辑器 getJSON() 形态；封面的标准编号等字段故意与文档库 meta 不一致，用来证明导出前做了封面同步），
 * 另在其上补引言、附录、参考文献，并让标题带上 & < > " 等需要转义的字符。
 *
 * PDF 管线（vivliostyle + poppler）在这里用桩替换：接口的职责是按编辑器同样的方式构建请求并交给管线，
 * 管线本身由 convert 模块的测试与打包产物上的端到端比对覆盖。
 */
const fixtureContent = JSON.parse(
  readFileSync(
    join(__dirname, '__fixtures__', 'standard-document.json'),
    'utf8',
  ),
) as { type: string; content: PMJsonNode[] } & Record<string, unknown>;

const fixtureMeta = {
  standardNo: 'GB/T 46687.3—2026',
  icsCode: '01.120',
  ccsCode: 'A 00',
  titleCn: '标准机器语言表达',
  titleEn: 'Machine-readable representation of standards',
  standardType: 'national',
  issuer: '国家市场监督管理总局',
  publishDate: '2026-06-01',
  implementDate: '2026-12-01',
  proposer: '提出单位',
  technicalCommittee: '归口单位',
};

const text = (value: string): PMJsonNode => ({ type: 'text', text: value });
const paragraph = (nodeId: string, value: string): PMJsonNode => ({
  type: 'stdParagraph',
  attrs: { nodeId },
  content: [text(value)],
});

/** 夹具 + 引言 + 两个附录 + 参考文献；附录与参考文献标题含需转义的字符。 */
function richContent(): Record<string, unknown> {
  const head = fixtureContent.content.filter((node) => node.type !== 'chapter');
  const chapters = fixtureContent.content.filter(
    (node) => node.type === 'chapter',
  );
  const appendix = (
    nodeId: string,
    normative: boolean,
    title: string,
  ): PMJsonNode => ({
    type: 'appendix',
    attrs: { nodeId, normative },
    content: [
      {
        type: 'appendixLabel',
        content: [text(normative ? '（规范性）' : '（资料性）')],
      },
      { type: 'appendixTitle', content: [text(title)] },
      paragraph(`${nodeId}-p`, '附录正文'),
    ],
  });
  return {
    ...fixtureContent,
    content: [
      ...head,
      {
        type: 'introduction',
        attrs: { nodeId: 'intro' },
        content: [paragraph('intro-p', '引言正文')],
      },
      ...chapters,
      appendix('app-a', true, '附 <录> & "甲"'),
      appendix('app-b', false, '&amp; 乙'),
      {
        type: 'bibliography',
        content: [
          { type: 'bibliographyTitle', content: [text('参考文献')] },
          {
            type: 'bibEntry',
            attrs: { nodeId: 'bib-1' },
            content: [text('GB/T 1—2020 "标准" & <说明>')],
          },
        ],
      },
    ],
  };
}

/** 单元格里只有一段文字的表；footnoteRef 为单元格内的表脚注引用目标（可指向不存在的定义）。 */
function table(nodeId: string, footnoteRef?: string): PMJsonNode {
  return {
    type: 'stdTable',
    attrs: { nodeId },
    content: [
      { type: 'tableCaption', content: [text('尺寸表')] },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                attrs: { colspan: 1, rowspan: 1 },
                content: [
                  {
                    type: 'paragraph',
                    content: [
                      text('尺寸'),
                      ...(footnoteRef === undefined
                        ? []
                        : [
                            {
                              type: 'tableFootnoteRef',
                              attrs: { targetId: footnoteRef },
                            },
                          ]),
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

/** 表脚注引用指向不存在的定义：脚注校验会拦下 HTML/PDF（json 不检查）。 */
function danglingFootnoteDoc(): Record<string, unknown> {
  return chapterOnlyDoc(table('t1', 'missing'));
}

/**
 * 把表当作条来引用（refType 为 clause 而目标是表）：输出边界检查拦下 HTML/PDF，
 * 语义 JSON 不检查、保留原稿。
 */
function wrongTypeReferenceDoc(): Record<string, unknown> {
  return chapterOnlyDoc(
    {
      type: 'stdParagraph',
      attrs: { nodeId: 'p1' },
      content: [
        text('见'),
        {
          type: 'text',
          text: '表1',
          marks: [
            { type: 'crossRef', attrs: { refId: 't1', refType: 'clause' } },
          ],
        },
      ],
    },
    table('t1'),
  );
}

function chapterOnlyDoc(...children: PMJsonNode[]): Record<string, unknown> {
  return {
    type: 'doc',
    content: [
      {
        type: 'chapter',
        attrs: { nodeId: 'chapter-1' },
        content: [
          { type: 'chapterTitle', content: [text('范围')] },
          ...children,
        ],
      },
    ],
  };
}

/** 章里只有标题，再追加给定的顶层节点（用于构造不符合 schema 的文档）。 */
function chapterOnlyDocWith(extra: PMJsonNode): Record<string, unknown> {
  const doc = chapterOnlyDoc();
  return { ...doc, content: [...(doc.content as PMJsonNode[]), extra] };
}

function figure(nodeId: string, src: string): PMJsonNode {
  return {
    type: 'figure',
    attrs: { nodeId },
    content: [
      { type: 'figureImage', attrs: { src } },
      { type: 'figureCaption', content: [text('示意图')] },
    ],
  };
}

interface ErrorBody {
  statusCode: number;
  message: string;
  detail?: string;
  source?: string;
  problems?: { source: string; code: string; message: string }[];
  missingDependencies?: string[];
}

interface Download {
  status: number;
  headers: Record<string, string>;
  bytes: Buffer;
}

type Format = 'pdf' | 'xml' | 'html' | 'json';
const EXPORT_PATH = (id: number | string, format: Format) =>
  `/api/documents/${id}/export/${format}`;
const disposition = (filename: string) =>
  `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`;
const PDF_BYTES = Buffer.from('%PDF-1.7\n% 测试桩生成，不是真实 PDF\n', 'utf8');
const SECRET = '机密正文-8f3a91';

/** 捕获并静默 Nest Logger 的输出，返回捕获到的全部日志文本。 */
function captureLogs() {
  const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map(
    (level) => jest.spyOn(Logger.prototype, level).mockImplementation(),
  );
  return {
    text: () =>
      spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) => args.map(String).join(' '))
        .join('\n'),
    restore: () => spies.forEach((spy) => spy.mockRestore()),
  };
}

describe('GET /api/documents/:id/export/{pdf,xml,html,json}', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;

  /** 桩的当前状态；每个用例开始前复位。 */
  const stubState = { htmlToPdf: true, missing: [] as string[] };
  /** 替换 ConvertService：不依赖本机是否装有 vivliostyle/poppler，并可记录管线调用。 */
  const convertStub = {
    getCapabilities: jest.fn(() => ({ htmlToPdf: stubState.htmlToPdf })),
    getHtmlPdfMissingDependencies: jest.fn(() => stubState.missing),
    convertHtmlToPdf: jest.fn<Promise<Buffer>, [unknown]>(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [DocumentEntity, VersionEntity, TemplateEntity],
          synchronize: true,
        }),
        DocumentModule,
        ExportModule,
      ],
    })
      .overrideProvider(ConvertService)
      .useValue(convertStub)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');
    http = request(await app.getUrl());
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    stubState.htmlToPdf = true;
    stubState.missing = [];
    convertStub.getCapabilities.mockClear();
    convertStub.getHtmlPdfMissingDependencies.mockClear();
    convertStub.convertHtmlToPdf.mockReset();
    convertStub.convertHtmlToPdf.mockResolvedValue(PDF_BYTES);
  });

  async function createDoc(
    overrides: {
      meta?: Record<string, unknown>;
      stage?: string;
      content?: Record<string, unknown> | null;
    } = {},
  ): Promise<number> {
    const res = await http
      .post('/api/documents')
      .send({
        title: '测试标准',
        meta: fixtureMeta,
        stage: 'working_draft',
        content: richContent(),
        ...overrides,
      })
      .expect(201);
    return (res.body as { id: number }).id;
  }

  it('archived documents export DOCX, HTML, XML and PDF using the enabled PDF pipeline', async () => {
    const id = await createDoc();
    await http.post(`/api/documents/${id}/archive`).expect(200);
    for (const format of ['docx', 'html', 'xml', 'pdf']) {
      const result = await download(`/api/documents/${id}/export/${format}`);
      expect({ format, status: result.status }).toEqual({ format, status: 200 });
      expect(result.bytes.length).toBeGreaterThan(0);
    }
    expect(convertStub.convertHtmlToPdf).toHaveBeenCalled();
  });

  async function download(path: string): Promise<Download> {
    const res = await http
      .get(path)
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    return {
      status: res.status,
      headers: res.headers as Record<string, string>,
      bytes: res.body as Buffer,
    };
  }

  const errorBody = (result: Download) =>
    JSON.parse(result.bytes.toString('utf8')) as ErrorBody;

  /** 编辑器在导出前对文档做的封面同步（接口应当对同一份库内容做同样的事）。 */
  const synchronized = (
    content: Record<string, unknown> = richContent(),
    meta: Record<string, unknown> = fixtureMeta,
  ): PMJsonNode =>
    synchronizeCoverMetadata(
      content,
      meta as unknown as DocumentMeta,
    ) as unknown as PMJsonNode;

  /**
   * 编辑器交给导出函数的是 ProseMirror 文档（导出函数内部先调 toJSON()）：属性按生产 schema 补齐并排序。
   * 接口对库内内容做同样的校验与 toJSON()，所以手写的、不是 getJSON() 形态的内容要用它计算期望值。
   */
  const editorForm = (content: Record<string, unknown>): PMJsonNode =>
    validateContent(synchronized(content)).toJSON() as PMJsonNode;

  it('uses the latest source template layout for existing documents in both print exports', async () => {
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const savedLayout: CoverLayoutConfig = {
      notice: { text: '旧封面声明', position: 'above_dates' },
      watermark: { enabled: true, kind: 'image', frequency: 'every', dataUrl: image, opacity: 0.18 },
    };
    const template = (await http.post('/api/templates').send({
      name: '更新导出版式', baseType: 'group', coverLayout: savedLayout,
    }).expect(201)).body as { id: number; uid: string; revision: number };
    const id = await createDoc({ meta: {
      ...fixtureMeta, standardType: 'group', standardNo: 'T/SES 1—2026',
      sourceTemplateUid: template.uid, coverLayout: savedLayout,
    } });
    const previous = (await http.get(`/api/documents/${id}`).expect(200)).body as unknown;
    const templateUrl = `/api/templates/${template.id}`;
    const layoutUrl = `/api/templates/${template.uid}/export-cover-layout`;
    const latestLayout: CoverLayoutConfig = {
      logo: { dataUrl: image, position: 'top_left', widthMm: 32, heightMm: 18 },
      notice: { text: '新封面声明', position: 'above_dates' },
      backCover: { enabled: true, copyrightNotice: '新版权页' },
      watermark: { enabled: true, kind: 'image', frequency: 'every', dataUrl: image, opacity: 1 },
    };
    const updated = (await http.put(templateUrl).send({
      baseRevision: template.revision, coverLayout: latestLayout,
    }).expect(200)).body as { revision: number };

    const docx = await download(`/api/documents/${id}/export/docx`);
    expect(docx.status).toBe(200);
    const entries = readZipEntries(docx.bytes);
    expect(entries.get('word/document.xml')?.toString()).toContain('新封面声明');
    expect(entries.get('word/document.xml')?.toString()).toContain('新版权页');
    expect(entries.get('word/document.xml')?.toString()).not.toContain('旧封面声明');
    expect(entries.get('word/header1.xml')?.toString()).toContain('<a:alphaModFix amt="100000"/>');
    expect((await download(EXPORT_PATH(id, 'pdf'))).status).toBe(200);
    const request = convertStub.convertHtmlToPdf.mock.calls.at(-1)?.[0] as { html: string };
    expect(request.html).toContain('<div class="ses-cover-custom-logo ');
    expect(request.html).toContain('新版权页');
    expect(request.html).not.toContain('旧封面声明');
    const watermarkStyle = /<style id="ses-pdf-watermark">([\s\S]*?)<\/style>/.exec(request.html)?.[1] ?? '';
    const watermarkSvg = /data:image\/svg\+xml,([^"]+)/.exec(watermarkStyle)?.[1] ?? '';
    expect(decodeURIComponent(watermarkSvg)).toContain('opacity="1" preserveAspectRatio="none"');
    expect((await http.get(layoutUrl).expect(200).expect('Cache-Control', 'no-store')).body.coverLayout).toMatchObject(latestLayout);

    await http.put(templateUrl).send({ baseRevision: updated.revision, coverLayout: null }).expect(200);
    expect((await http.get(layoutUrl).expect(200)).body).toEqual({ coverLayout: null });
    const cleared = readZipEntries((await download(`/api/documents/${id}/export/docx`)).bytes);
    expect(cleared.get('word/header1.xml')?.toString()).not.toContain('SesWatermark');

    await http.delete(templateUrl).expect(204);
    expect((await http.get(layoutUrl).expect(200)).body).toEqual({});
    const fallback = readZipEntries((await download(`/api/documents/${id}/export/docx`)).bytes);
    expect(fallback.get('word/document.xml')?.toString()).toContain('旧封面声明');
    expect(fallback.get('word/header1.xml')?.toString()).toContain('<a:alphaModFix amt="18000"/>');
    expect((await http.get(`/api/documents/${id}`).expect(200)).body).toEqual(previous);
  });

  describe.each<Format>(['pdf', 'html', 'json'])('%s：错误响应', (format) => {
    it('文档不存在返回 404', async () => {
      expect((await download(EXPORT_PATH(987654, format))).status).toBe(404);
    });

    it('id 不是整数返回 400', async () => {
      expect((await download(EXPORT_PATH('abc', format))).status).toBe(400);
    });

    it('内容为空返回 422 与中文说明（null、空对象、无顶层节点）', async () => {
      for (const content of [
        null,
        {},
        { type: 'doc' },
        { type: 'doc', content: [] },
      ]) {
        const id = await createDoc({ content });
        const res = await download(EXPORT_PATH(id, format));
        expect(res.status).toBe(422);
        const body = errorBody(res);
        expect(body.statusCode).toBe(422);
        expect(body.message).toContain('文档内容为空');
        expect(body.message).toContain(format.toUpperCase());
      }
      expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
    });

    it('库中内容结构损坏（节点为 null）返回 422，而不是 500', async () => {
      const id = await createDoc({
        content: { type: 'doc', content: [null] } as never,
      });
      const res = await download(EXPORT_PATH(id, format));
      expect(res.status).toBe(422);
      expect(errorBody(res).message).toContain('文档内容结构无法解析');
      expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
    });

    it('内容不符合生产 schema（未知节点类型）返回 422：source=schema、问题定位；日志不含节点类型', async () => {
      const logs = captureLogs();
      try {
        const id = await createDoc({
          content: chapterOnlyDocWith({
            type: 'mystery',
            attrs: { nodeId: 'bad-1' },
          }),
        });
        const res = await download(EXPORT_PATH(id, format));
        expect(res.status).toBe(422);
        const body = errorBody(res);
        expect(body.statusCode).toBe(422);
        expect(body.source).toBe('schema');
        expect(body.message).toContain('文档内容不符合编辑器文档结构');
        expect(body.message).toContain(`无法导出 ${format.toUpperCase()}`);
        expect(body.message).toContain('未知的节点类型「mystery」');
        // 路径按封面同步之后的文档计算：库里没有封面，同步时在最前面插入了 coverPage，mystery 成为第 3 个顶层节点。
        expect(body.problems).toEqual([
          {
            source: 'schema',
            code: 'unknown-node-type',
            message: '未知的节点类型「mystery」',
            path: '/content/2',
            nodeType: 'mystery',
            nodeId: 'bad-1',
          },
        ]);
        const logged = logs.text();
        expect(logged).toContain(`文档 #${id} 内容不符合编辑器文档结构`);
        expect(logged).toContain('unknown-node-type');
        expect(logged).not.toContain('mystery');
        expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('违反内容约束返回 422，给出内容表达式与实际子节点；响应与日志都不含正文', async () => {
      const logs = captureLogs();
      try {
        const id = await createDoc({
          content: {
            type: 'doc',
            content: [
              {
                type: 'chapter',
                attrs: { nodeId: 'c1' },
                // 章必须以 chapterTitle 开头；这里直接放了带正文的段落。
                content: [paragraph('p1', SECRET)],
              },
            ],
          },
        });
        const res = await download(EXPORT_PATH(id, format));
        expect(res.status).toBe(422);
        const body = errorBody(res);
        expect(body.source).toBe('schema');
        expect(body.problems?.[0]).toMatchObject({
          source: 'schema',
          code: 'invalid-content',
          nodeType: 'chapter',
          nodeId: 'c1',
          actualChildren: ['stdParagraph'],
        });
        expect(res.bytes.toString('utf8')).not.toContain(SECRET);
        expect(logs.text()).not.toContain(SECRET);
        expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
      } finally {
        logs.restore();
      }
    });

    it('旧版 standardDoc 根（不在生产 schema 中）返回 422 而不是导出', async () => {
      const id = await createDoc({
        content: { ...chapterOnlyDoc(), type: 'standardDoc' },
      });
      const res = await download(EXPORT_PATH(id, format));
      expect(res.status).toBe(422);
      expect(errorBody(res).problems?.[0]).toMatchObject({
        source: 'schema',
        code: 'unknown-node-type',
        path: '',
        nodeType: 'standardDoc',
      });
    });
  });

  describe.each<Format>(['pdf', 'xml', 'html'])('%s：导出前检查', (format) => {
    it('脚注校验未通过返回 422，含 message、detail、problems', async () => {
      const id = await createDoc({ content: danglingFootnoteDoc() });
      const res = await download(EXPORT_PATH(id, format));
      expect(res.status).toBe(422);
      const body = errorBody(res);
      expect(body.source).toBe('footnote');
      expect(body.message).toContain('脚注校验未通过，暂不能导出');
      expect(body.detail).toBe(body.message);
      expect(body.problems?.map((p) => p.code)).toEqual(['dangling-footnote']);
      expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
    });

    it('输出边界问题返回 422，含 detail 与带位置的 problems', async () => {
      const id = await createDoc({
        content: wrongTypeReferenceDoc(),
      });
      const res = await download(EXPORT_PATH(id, format));
      expect(res.status).toBe(422);
      const body = errorBody(res);
      expect(body.source).toBe('output-boundary');
      expect(body.message).toContain('导出被阻止');
      expect(body.detail).toContain('导出被阻止');
      expect(body.problems?.[0]).toMatchObject({
        source: 'output-boundary',
        code: 'unsupported-output',
      });
      expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
    });
  });

  describe('XML（GB/T 46687.2—2026）', () => {
    it('无图片资源：返回 application/xml、.xml 文件名与 GB/T 46687.2 XML 文本', async () => {
      const content = chapterOnlyDoc(paragraph('p-xml', '标准条文正文。'));
      const id = await createDoc({ content });
      const res = await download(EXPORT_PATH(id, 'xml'));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(
        'application/xml; charset=utf-8',
      );
      expect(res.headers['content-disposition']).toBe(
        disposition('标准机器语言表达.xml'),
      );
      expect(res.headers['content-length']).toBe(String(res.bytes.length));
      const expected = await buildXml46687Package({
        pmDoc: synchronized(content),
        documentMeta: fixtureMeta as unknown as DocumentMeta,
      });
      const expectedWarnings = expected.problems.filter(
        (problem) => problem.severity === 'warning',
      );
      expect(res.headers[WARNING_COUNT_HEADER.toLowerCase()]).toBe(
        String(expectedWarnings.length),
      );
      expect(res.bytes.toString('utf8')).toBe(expected.xml);
      expect(expected.xml).toContain('<standard');
      expect(expected.xml).toContain('GB/T 46687.3');
      expect(expected.xml).not.toContain('urn:csbts:std:xml:1.0');
    });

    it('含 data URL 图片资源：返回 application/zip、.zip 文件名与标准资源包', async () => {
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'xml'));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/zip');
      expect(res.headers['content-disposition']).toBe(
        disposition('标准机器语言表达.zip'),
      );
      expect(res.headers['content-length']).toBe(String(res.bytes.length));

      const entries = readZipEntries(res.bytes);
      expect(entries.has('standard.xml')).toBe(true);
      expect(entries.has('manifest.json')).toBe(true);
      const xml = entries.get('standard.xml')!.toString('utf8');
      expect(xml).toContain('<standard');
      expect(xml).toContain('GB/T 46687.3');
      expect(xml).not.toContain('GB/T 00000');
      expect(xml).toContain('附 &lt;录&gt; &amp; "甲"');
    });

    it('非 data URL 外部图片在服务端被拒绝（不访问网络），返回 422 且日志不含正文', async () => {
      const logs = captureLogs();
      try {
        const id = await createDoc({
          content: chapterOnlyDoc(
            paragraph('p-secret', SECRET),
            figure('fig-ext', 'http://127.0.0.1:9/ext.png'),
          ),
        });
        const res = await download(EXPORT_PATH(id, 'xml'));
        expect(res.status).toBe(422);
        const body = errorBody(res);
        expect(body.source).toBe('xml46687');
        expect(
          body.problems?.some((p) => p.code === 'resource-load-failed'),
        ).toBe(true);
        expect(res.bytes.toString('utf8')).not.toContain(SECRET);
        expect(logs.text()).toContain(`文档 #${id} XML 导出被阻止`);
        expect(logs.text()).not.toContain(SECRET);
      } finally {
        logs.restore();
      }
    });

    it('文件名：titleCn 为空白用「标准文件」', async () => {
      const res = await download(
        EXPORT_PATH(
          await createDoc({
            meta: { ...fixtureMeta, titleCn: '  ' },
            content: chapterOnlyDoc(paragraph('p1', '正文。')),
          }),
          'xml',
        ),
      );
      expect(res.status).toBe(200);
      expect(res.headers['content-disposition']).toBe(
        disposition('标准文件.xml'),
      );
    });

    it('含 coverLayout 时照常导出 XML 且响应头携带 cover-layout-print-only 非阻断告警', async () => {
      const id = await createDoc({
        meta: {
          ...fixtureMeta,
          standardType: 'group',
          coverLayout: {
            notice: { text: '内部受控声明', position: 'above_dates' },
            backCover: { enabled: true, copyrightNotice: '© 2026' },
          },
        },
        content: chapterOnlyDoc(paragraph('p1', '正文。')),
      });
      const res = await download(EXPORT_PATH(id, 'xml'));
      expect(res.status).toBe(200);
      const rawWarnings = res.headers[WARNINGS_HEADER.toLowerCase()];
      const warnings = JSON.parse(
        decodeURIComponent(rawWarnings),
      ) as ExportWarning[];
      expect(warnings.some((w) => w.code === 'cover-layout-print-only')).toBe(
        true,
      );
    });
  });

  describe('HTML', () => {
    it('响应头：text/html、attachment 与 UTF-8 文件名、内容长度', async () => {
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'html'));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.headers['content-disposition']).toBe(
        disposition('标准机器语言表达.html'),
      );
      expect(res.headers['content-length']).toBe(String(res.bytes.length));
    });

    it('内容与「同步封面后直接调用 @ses/io 的 exportSemanticHtml」逐字相同', async () => {
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'html'));
      const expected = exportSemanticHtml(synchronized());
      expect(res.bytes.toString('utf8')).toBe(expected);

      // 不是空转：是 screen 变体的完整页面，含附录与转义后的标题，封面按文档库 meta 同步。
      expect(expected).toContain('data-variant="screen"');
      expect(expected).toContain('附 &lt;录&gt; &amp; "甲"');
      expect(expected).toContain('GB/T 46687.3');
      expect(expected).not.toContain('GB/T 00000');
      expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
    });

    it('文件名：titleCn 为空白用「标准文件」，特殊字符按 RFC 5987 转义，极长标题有上界', async () => {
      const blank = await download(
        EXPORT_PATH(
          await createDoc({ meta: { ...fixtureMeta, titleCn: '  ' } }),
          'html',
        ),
      );
      expect(blank.headers['content-disposition']).toBe(
        disposition('标准文件.html'),
      );
      const special = await download(
        EXPORT_PATH(
          await createDoc({ meta: { ...fixtureMeta, titleCn: "A(1)'*!/" } }),
          'html',
        ),
      );
      expect(special.headers['content-disposition']).toBe(
        "attachment; filename*=UTF-8''A%281%29%27%2A%21%2F.html",
      );
      const long = await download(
        EXPORT_PATH(
          await createDoc({
            meta: { ...fixtureMeta, titleCn: '标准机器语言表达'.repeat(250) },
          }),
          'html',
        ),
      );
      expect(long.status).toBe(200);
      expect(long.headers['content-disposition'].length).toBeLessThanOrEqual(
        CONTENT_DISPOSITION_MAX_LENGTH,
      );
      expect(long.headers['content-disposition']).toMatch(
        /…\.html$|%E2%80%A6\.html$/,
      );
    });
  });

  describe('JSON', () => {
    it('响应头：application/json、attachment 与 UTF-8 文件名、内容长度', async () => {
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'json'));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe(
        'application/json; charset=utf-8',
      );
      expect(res.headers['content-disposition']).toBe(
        disposition('标准机器语言表达.json'),
      );
      expect(res.headers['content-length']).toBe(String(res.bytes.length));
    });

    it('内容与「同步封面后直接调用 @ses/io 的 exportSemanticJson，两空格缩进」逐字相同', async () => {
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'json'));
      const expected = JSON.stringify(
        exportSemanticJson(synchronized()),
        null,
        2,
      );
      expect(res.bytes.toString('utf8')).toBe(expected);

      // 不是空转：是语义 JSON（含编号），封面按文档库 meta 同步。
      const parsed = JSON.parse(expected) as unknown;
      expect(typeof parsed).toBe('object');
      expect(expected).toContain('GB/T 46687.3');
      expect(expected).not.toContain('GB/T 00000');
      expect(expected).toContain('"number"');
      expect(expected).toContain('附 <录> & \\"甲\\"');
    });

    it('不做导出前检查（与编辑器一致）：HTML/PDF 会被拦下的内容仍可导出 JSON', async () => {
      for (const content of [danglingFootnoteDoc(), wrongTypeReferenceDoc()]) {
        const id = await createDoc({ content });
        expect((await download(EXPORT_PATH(id, 'html'))).status).toBe(422);
        const res = await download(EXPORT_PATH(id, 'json'));
        expect(res.status).toBe(200);
        expect(res.bytes.toString('utf8')).toBe(
          JSON.stringify(exportSemanticJson(editorForm(content)), null, 2),
        );
      }
    });

    it('文件名：titleCn 为空用「标准文件」', async () => {
      const res = await download(
        EXPORT_PATH(
          await createDoc({ meta: { ...fixtureMeta, titleCn: '' } }),
          'json',
        ),
      );
      expect(res.headers['content-disposition']).toBe(
        disposition('标准文件.json'),
      );
    });
  });

  describe('PDF', () => {
    it('管线不可用（htmlToPdf 为 false）返回 503，说明缺少的依赖，不调用管线', async () => {
      stubState.htmlToPdf = false;
      stubState.missing = ['@vivliostyle/cli', 'poppler(pdftotext/pdfinfo)'];
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'pdf'));
      expect(res.status).toBe(503);
      const body = errorBody(res);
      expect(body.statusCode).toBe(503);
      expect(body.message).toContain('PDF 导出不可用');
      expect(body.message).toContain('@vivliostyle/cli');
      expect(body.message).toContain('poppler(pdftotext/pdfinfo)');
      expect(body.missingDependencies).toEqual([
        '@vivliostyle/cli',
        'poppler(pdftotext/pdfinfo)',
      ]);
      expect(convertStub.getCapabilities).toHaveBeenCalled();
      expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
    });

    it('管线不可用但依赖列表为空时仍给出可读的 503 说明', async () => {
      stubState.htmlToPdf = false;
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'pdf'));
      expect(res.status).toBe(503);
      expect(errorBody(res).message).toContain('@vivliostyle/cli 或 poppler');
    });

    it('管线不可用时，404 与 422 仍先于 503 返回', async () => {
      stubState.htmlToPdf = false;
      expect((await download(EXPORT_PATH(987654, 'pdf'))).status).toBe(404);
      const emptyId = await createDoc({
        content: { type: 'doc', content: [] },
      });
      expect((await download(EXPORT_PATH(emptyId, 'pdf'))).status).toBe(422);
      const blockedId = await createDoc({
        content: wrongTypeReferenceDoc(),
      });
      expect((await download(EXPORT_PATH(blockedId, 'pdf'))).status).toBe(422);
    });

    it('管线可用：返回 application/pdf、文件名头与管线产出的字节', async () => {
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'pdf'));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition']).toBe(
        disposition('标准机器语言表达.pdf'),
      );
      expect(res.headers['content-length']).toBe(String(PDF_BYTES.length));
      expect(res.bytes.equals(PDF_BYTES)).toBe(true);
      expect(convertStub.convertHtmlToPdf).toHaveBeenCalledTimes(1);
    });

    it('交给管线的 html、toc、docTitle 与编辑器路径构建的请求完全一致', async () => {
      const id = await createDoc();
      await download(EXPORT_PATH(id, 'pdf'));

      // 编辑器：封面同步 → buildPdfExportRequest(doc, irMetaFromDocumentMeta(文档 meta))，再取 html/toc/docTitle POST。
      const editorRequest = buildPdfExportRequest(
        synchronized(),
        irMetaFromDocumentMeta(fixtureMeta as unknown as DocumentMeta),
      );
      expect(convertStub.convertHtmlToPdf).toHaveBeenCalledTimes(1);
      const input = convertStub.convertHtmlToPdf.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(Object.keys(input).sort()).toEqual(['docTitle', 'html', 'toc']);
      expect(input.html).toBe(editorRequest.html);
      expect(input.toc).toEqual(editorRequest.toc);
      expect(input.docTitle).toBe(editorRequest.docTitle);

      // 不是空转：print 变体、封面已同步、目次含前置与正文分区且还原了转义。
      expect(editorRequest.html).toContain('data-variant="print"');
      expect(editorRequest.html).toContain('GB/T 46687.3');
      expect(editorRequest.html).not.toContain('GB/T 00000');
      expect(editorRequest.docTitle).toBe('标准机器语言表达');
      const divisions = new Set(editorRequest.toc.map((e) => e.division));
      expect(divisions).toEqual(new Set(['front', 'body']));
      expect(editorRequest.toc.map((e) => e.target)).toEqual(
        expect.arrayContaining([
          'front_foreword',
          'front_intro',
          'sec_A',
          'sec_B',
          'sec_bibliography',
        ]),
      );
      expect(editorRequest.toc.map((e) => e.text)).toEqual(
        expect.arrayContaining([
          '附录A　（规范性）附 <录> & "甲"',
          '附录B　（资料性）&amp; 乙',
        ]),
      );
    });

    it.each(['published', 'comment_draft'])(
      'PDF 封面读取文档库实际阶段 %s',
      async (stage) => {
        const id = await createDoc({ stage });
        await download(EXPORT_PATH(id, 'pdf'));
        const input = convertStub.convertHtmlToPdf.mock.calls[0][0] as {
          html: string;
        };
        expect(input.html).toContain('data-type="cover"');
        expect(input.html).not.toContain('（工作草案）');
        if (stage === 'comment_draft')
          expect(input.html).toContain('（征求意见稿）');
      },
    );

    it('docTitle 取文档库 meta 的标题（覆盖文档内旧值），而不是封面里的旧标题', async () => {
      const id = await createDoc({
        meta: { ...fixtureMeta, titleCn: '新标题 & "更新"' },
      });
      await download(EXPORT_PATH(id, 'pdf'));
      const input = convertStub.convertHtmlToPdf.mock.calls[0][0] as {
        docTitle: string;
        html: string;
      };
      expect(input.docTitle).toBe('新标题 & "更新"');
      expect(input.html).toContain(
        '<h1 class="ses-doc-title">新标题 &amp; "更新"</h1>',
      );
    });

    it('文件名：titleCn 为空白用「标准文件」', async () => {
      const res = await download(
        EXPORT_PATH(
          await createDoc({ meta: { ...fixtureMeta, titleCn: ' ' } }),
          'pdf',
        ),
      );
      expect(res.headers['content-disposition']).toBe(
        disposition('标准文件.pdf'),
      );
    });

    describe('不访问网络资源（防 SSRF，与 DOCX 一致）', () => {
      const DATA_URL =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      const EXTERNAL_SOURCES = [
        'http://127.0.0.1:9/a.png',
        'https://127.0.0.1:9/b.png',
        '//127.0.0.1:9/c.png',
        '/relative/d.png',
        'file:///etc/hostname',
        'asset:abc',
        ' http://127.0.0.1:9/e.png',
      ];

      const warningsOf = (result: Download): ExportWarning[] => {
        const header = result.headers[WARNINGS_HEADER.toLowerCase()];
        return header
          ? (JSON.parse(decodeURIComponent(header)) as ExportWarning[])
          : [];
      };

      it('非 data URL 的图片在交给管线前被清空，并以 image-resource-failed 告警写入响应头；data URL 图片原样保留', async () => {
        const content = chapterOnlyDoc(
          ...EXTERNAL_SOURCES.map((src, i) => figure(`fig-${i}`, src)),
          figure('fig-data', DATA_URL),
        );
        const id = await createDoc({ content });
        const res = await download(EXPORT_PATH(id, 'pdf'));
        expect(res.status).toBe(200);

        const input = convertStub.convertHtmlToPdf.mock.calls[0][0] as {
          html: string;
        };
        // 页面里没有任何外部地址，data URL 仍在；被清空的图是 src=""。
        for (const src of EXTERNAL_SOURCES) {
          expect(input.html).not.toContain(src.trim());
        }
        expect(input.html).toContain(`src="${DATA_URL}"`);
        expect(
          input.html.match(/<img class="ses-figure-image" src=""/g),
        ).toHaveLength(EXTERNAL_SOURCES.length);
        // 除被清空的 src 外与编辑器路径构建的 print HTML 完全相同。
        const blanked = chapterOnlyDoc(
          ...EXTERNAL_SOURCES.map((_, i) => figure(`fig-${i}`, '')),
          figure('fig-data', DATA_URL),
        );
        expect(input.html).toBe(
          buildPdfExportRequest(
            synchronized(blanked),
            irMetaFromDocumentMeta(fixtureMeta as unknown as DocumentMeta),
          ).html,
        );

        expect(warningsOf(res)).toEqual(
          EXTERNAL_SOURCES.map((_, i) => ({
            code: 'image-resource-failed',
            nodeId: `fig-${i}`,
            message: EXTERNAL_IMAGE_REJECTED_MESSAGE,
          })),
        );
        expect(res.headers[WARNING_COUNT_HEADER.toLowerCase()]).toBe(
          String(EXTERNAL_SOURCES.length),
        );
      });

      it('行内图非 data URL 的图片同样在交给管线前被清空并记告警；附加图形、表格替代图形目前被输出边界检查拦下（422）', async () => {
        const inlineDoc = chapterOnlyDoc({
          type: 'stdParagraph',
          attrs: { nodeId: 'p-inline' },
          content: [
            text('行内'),
            {
              type: 'inlineImage',
              attrs: { src: 'http://127.0.0.1:9/i.png' },
            },
            {
              type: 'inlineImage',
              attrs: { src: DATA_URL, size: 'S' },
            },
          ],
        });
        const inlineId = await createDoc({ content: inlineDoc });
        const inlineRes = await download(EXPORT_PATH(inlineId, 'pdf'));
        expect(inlineRes.status).toBe(200);
        const inlineHtml = (
          convertStub.convertHtmlToPdf.mock.calls[0][0] as { html: string }
        ).html;
        expect(inlineHtml).not.toContain('http://127.0.0.1:9/i.png');
        expect(inlineHtml).toContain(
          `<img class="ses-inline-image" src="${DATA_URL}" alt="" data-size="S" />`,
        );
        expect(warningsOf(inlineRes)).toEqual([
          {
            code: 'image-resource-failed',
            message: EXTERNAL_IMAGE_REJECTED_MESSAGE,
          },
        ]);

        convertStub.convertHtmlToPdf.mockClear();
        const extFigure = figure('fig-ext', 'http://127.0.0.1:9/main.png');
        extFigure.attrs = {
          ...extFigure.attrs,
          additionalGraphics: [
            { nodeId: 'g-1', src: 'https://127.0.0.1:9/g.png' },
          ],
        };
        const extTable = table('t-ext');
        extTable.attrs = {
          ...extTable.attrs,
          alternativeGraphic: { nodeId: 'tg-1', src: '//127.0.0.1:9/alt.png' },
        };
        const id = await createDoc({
          content: chapterOnlyDoc(extFigure, extTable),
        });
        const res = await download(EXPORT_PATH(id, 'pdf'));
        expect(res.status).toBe(422);
        expect(errorBody(res).source).toBe('output-boundary');
        expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
      });

      it('POST /api/convert/html-to-pdf 已删除（不再接受任意 HTML 转 PDF）', async () => {
        const res = await http.post('/api/convert/html-to-pdf').send({
          html: '<img src="http://127.0.0.1:9/x.png">',
          toc: [],
          docTitle: 't',
        });
        expect(res.status).toBe(404);
        expect(convertStub.convertHtmlToPdf).not.toHaveBeenCalled();
        // 能力探测接口仍在。
        await http.get('/api/convert/capabilities').expect(200);
      });

      it('只含 data URL 图片的文档没有告警', async () => {
        const id = await createDoc();
        const res = await download(EXPORT_PATH(id, 'pdf'));
        expect(res.status).toBe(200);
        expect(res.headers[WARNING_COUNT_HEADER.toLowerCase()]).toBe('0');
        expect(res.headers[WARNINGS_HEADER.toLowerCase()]).toBeUndefined();
      });
    });

    it('管线执行失败返回 500，消息带原因', async () => {
      convertStub.convertHtmlToPdf.mockRejectedValue(
        new Error('vivliostyle 退出码 1'),
      );
      const id = await createDoc();
      const res = await download(EXPORT_PATH(id, 'pdf'));
      expect(res.status).toBe(500);
      expect(errorBody(res).message).toContain('PDF 导出失败');
      expect(errorBody(res).message).toContain('vivliostyle 退出码 1');
    });
  });
});
