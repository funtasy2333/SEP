import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chapter, doc, foreword, para } from '../test-support/sample-documents';
import { createTestApp, type TestApp } from '../test-support/test-app';
import { loadLanAccess } from './lan-access';

describe('共享模式', () => {
  it('未授权、格式错误、重复授权或缺少密钥均拒绝启动', () => {
    const fp = 'AB'.repeat(32);
    expect(() => loadLanAccess({})).toThrow('Missing LAN permissions');
    expect(() => loadLanAccess({ SES_LAN_READERS: 'invalid' })).toThrow(
      'Invalid client',
    );
    expect(() =>
      loadLanAccess({ SES_LAN_READERS: fp, SES_LAN_EDITORS: fp.toLowerCase() }),
    ).toThrow('Duplicate client');
    expect(() => loadLanAccess({ SES_LAN_READERS: fp })).toThrow(
      'SES_LAN_SERVER_KEY',
    );
  });

  // 仅用临时测试 CA，真实 TLS 套接字绑定回环，SQLite 使用内存库。
  describe('双向 TLS 与角色', () => {
    let t: TestApp;
    let dir: string;
    const file = (name: string) => join(dir, name);
    const read = (name: string) => readFileSync(file(name));
    const openssl = (...args: string[]) =>
      execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
    function issue(name: string) {
      openssl(
        'req',
        '-new',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-subj',
        '/CN=' + name,
        '-out',
        name + '.csr',
        '-keyout',
        name + '.key',
      );
      openssl(
        'x509',
        '-req',
        '-in',
        name + '.csr',
        '-CA',
        'ca.pem',
        '-CAkey',
        'ca.key',
        '-CAcreateserial',
        '-out',
        name + '.pem',
        '-days',
        '1',
      );
      return new X509Certificate(read(name + '.pem')).fingerprint256;
    }
    beforeAll(async () => {
      dir = mkdtempSync(join(tmpdir(), 'ses-lan-'));
      openssl(
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-subj',
        '/CN=SES Test CA',
        '-keyout',
        'ca.key',
        '-out',
        'ca.pem',
        '-days',
        '1',
        '-addext',
        'basicConstraints=critical,CA:TRUE',
      );
      issue('localhost');
      issue('guest');
      const lan = loadLanAccess({
        SES_LAN_SERVER_CERT: file('localhost.pem'),
        SES_LAN_SERVER_KEY: file('localhost.key'),
        SES_LAN_CLIENT_CA: file('ca.pem'),
        SES_LAN_READERS: issue('reader'),
        SES_LAN_EDITORS: issue('editor').toLowerCase().replaceAll(':', ''),
      });
      t = await createTestApp({ lan });
    });
    afterAll(async () => {
      await t?.app.close();
      if (dir) rmSync(dir, { recursive: true, force: true });
    });

    function status(
      client: string,
      path: string,
      method = 'GET',
      headers = {},
    ) {
      return new Promise<number | undefined>((resolve, reject) => {
        const req = request(
          t.url + path,
          {
            method,
            agent: false,
            servername: 'localhost',
            ca: read('ca.pem'),
            ...(client && {
              key: read(client + '.key'),
              cert: read(client + '.pem'),
            }),
            headers: { 'Content-Type': 'application/json', ...headers },
          },
          (res) => {
            resolve(res.statusCode);
            res.destroy();
          },
        );
        req.on('error', reject);
        req.end(
          method === 'POST'
            ? JSON.stringify({
                title: '合成稿',
                meta: { titleCn: '合成稿', standardType: 'group' },
              })
            : undefined,
        );
      });
    }

    const docs = '/api/documents';
    it('无证书不能握手，链有效但未列名也不能访问', async () => {
      await expect(status('', docs)).rejects.toThrow();
      for (const path of [docs, docs + '/1/events', '/', '/editor/1']) {
        expect(await status('guest', path)).toBe(403);
      }
      expect(await status('guest', docs, 'POST')).toBe(403);
    });

    it('编辑者可创建，读者可读取并订阅，不能写入', async () => {
      expect(await status('reader', docs, 'POST')).toBe(403);
      expect(await status('editor', docs, 'POST', { Origin: t.url })).toBe(201);
      const documents = await t.documents.findAll();
      expect(documents).toHaveLength(1);
      const path = docs + '/' + documents[0].id;
      for (const client of ['reader', 'editor']) {
        expect(await status(client, path)).toBe(200);
        expect(await status(client, path + '/events')).toBe(200);
      }
      expect(await status('reader', path, 'DELETE')).toBe(403);
    });

    it.each(['outline', 'nodes/ch-1', 'containers/foreword'])(
      '读取 %s 时仅编辑者可以持久化节点 ID 修复',
      async (route) => {
        const content = {
          ...doc(
            foreword('fw', para('intro', '前言')),
            chapter(
              'ch-1',
              '范围',
              para(null, '甲'),
              para('dup', '乙'),
              para('dup', '丙'),
            ),
          ),
        };
        const { id, revision } = await t.documents.create({
          title: '结构读取',
          meta: { titleCn: '结构读取', standardType: 'group' },
          content,
        });
        const path = docs + '/' + id + '/' + route;
        const changed = jest.fn();
        const subscription = t.events.events(id).subscribe(changed);
        try {
          for (const method of ['GET', 'HEAD']) {
            expect(await status('reader', path, method)).toBe(200);
            const stored = await t.documents.findOne(id);
            expect(stored.revision).toBe(revision);
            expect(stored.content).toEqual(content);
            expect(changed).not.toHaveBeenCalled();
          }
          expect(await status('editor', path)).toBe(200);
          expect((await t.documents.findOne(id)).revision).toBe(revision + 1);
          expect(changed).toHaveBeenCalledTimes(1);
          expect(changed).toHaveBeenCalledWith(
            expect.objectContaining({
              source: 'system',
              revision: revision + 1,
            }),
          );
        } finally {
          subscription.unsubscribe();
        }
      },
    );

    it('共享证书不授权跨站请求、系统管理和 MCP', async () => {
      expect(
        await status('editor', docs, 'POST', {
          Origin: 'https://other.example',
        }),
      ).toBe(403);
      expect(
        await status('reader', docs, 'GET', { 'Sec-Fetch-Site': 'cross-site' }),
      ).toBe(403);
      for (const path of [
        '/api/system/info',
        '/api/mcp-view/consume',
        '/mcp',
        '/mcp/instance',
      ]) {
        expect(await status('editor', path)).toBe(403);
        expect(await status('editor', path, 'POST')).toBe(403);
      }
    });
  });
});
