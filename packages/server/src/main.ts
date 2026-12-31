import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app-setup';
import { formatListenUrl, resolveListenAddress } from './listen-host';
import type { NextFunction, Request, Response } from 'express';
import { mkdirSync, readFileSync, statSync } from 'fs';
import { createServer, type RequestListener } from 'node:http';
import { createServer as createSecureServer } from 'node:https';
import { loadLanAccess } from './common/lan-access';
import { extname, join, resolve } from 'path';

function loadEnv() {
  const envPath = resolve(process.cwd(), '../../.env');
  try {
    const content = readFileSync(envPath, 'utf-8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx < 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // .env 不存在时忽略
  }
}

async function bootstrap() {
  loadEnv();

  const { host, loopback } = resolveListenAddress();
  const lan = loopback ? undefined : loadLanAccess(process.env);

  // 确保数据目录存在
  mkdirSync(join(process.cwd(), 'data'), { recursive: true });

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    httpsOptions: lan?.httpsOptions,
  });

  // JSON 请求体上限与路由前缀（/api；MCP 端点 /mcp 不带前缀）：与测试应用共用同一份配置
  configureApp(app, lan);

  // 启用 CORS 允许前端访问
  if (!lan)
    app.enableCors({
      origin: ['http://localhost:5173', 'http://localhost:5174'],
      credentials: true,
    });

  // The portable release serves the built editor through the same Express app as the API.
  const clientDist = process.env.SES_CLIENT_DIST?.trim();
  if (clientDist) {
    const index = resolve(clientDist, 'index.html');
    if (!statSync(index).isFile())
      throw new Error('Missing bundled editor index.html');
    app.useStaticAssets(clientDist);
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        req.accepts('html') &&
        !/^\/(?:api|mcp)(?:\/|$)/i.test(req.path) &&
        !extname(req.path)
      ) {
        res.sendFile('index.html', { root: clientDist });
        return;
      }
      next();
    });
  }

  const port = process.env.PORT ?? 3000;
  await app.listen(port, host);
  if (clientDist) {
    const handler = app.getHttpAdapter().getInstance() as RequestListener;
    const front = lan
      ? createSecureServer(lan.httpsOptions, handler)
      : createServer(handler);
    try {
      await new Promise<void>((ready, reject) => {
        front.once('error', reject);
        front.listen(5173, host, ready);
      });
    } catch (error) {
      await app.close();
      throw error;
    }
  }
  console.log(`SES Server running on ${formatListenUrl(host, port, !!lan)}`);
}
bootstrap().catch(() => {
  console.error(
    'SES 启动失败，请检查端口、目录权限和非回环监听所需的 SES_LAN_* 双向 TLS 配置。',
  );
  process.exitCode = 1;
});
