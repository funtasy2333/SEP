import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app-setup';
import {
  formatListenUrl,
  NON_LOOPBACK_WARNING,
  resolveListenAddress,
} from './listen-host';
import type { NextFunction, Request, Response } from 'express';
import { mkdirSync, readFileSync, statSync } from 'fs';
import { createServer } from 'http';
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

  // 确保数据目录存在
  mkdirSync(join(process.cwd(), 'data'), { recursive: true });

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // JSON 请求体上限与路由前缀（/api；MCP 端点 /mcp 不带前缀）：与测试应用共用同一份配置
  configureApp(app);

  // 启用 CORS 允许前端访问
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

  // 默认只监听本机（127.0.0.1）：REST 接口没有鉴权。SES_LISTEN_HOST 可覆盖，见 listen-host.ts。
  const port = process.env.PORT ?? 3000;
  const { host, loopback } = resolveListenAddress();
  await app.listen(port, host);
  if (clientDist) {
    const front = createServer(app.getHttpAdapter().getInstance());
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
  console.log(`SES Server running on ${formatListenUrl(host, port)}`);
  if (!loopback) console.warn(`警告：${NON_LOOPBACK_WARNING}`);
}
bootstrap();
