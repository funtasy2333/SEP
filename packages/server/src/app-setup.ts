import { RequestMethod } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { accessMiddleware, type LanAccess } from './common/lan-access';
import { hostCheckMiddleware } from './common/host-check';
import { MCP_PATH } from './mcp/mcp.constants';
import {
  SES_PACKAGE_BODY_LIMIT,
  SES_PACKAGE_MIME,
} from './ses-package/ses-package-format';
import {
  SES_TEMPLATE_BODY_LIMIT,
  SES_TEMPLATE_MIME,
} from './template/template-package-format';

/** JSON 请求体上限：文档正文内嵌 data URL 图片，保存文档的请求可能远超默认的 100kb。 */
export const JSON_BODY_LIMIT = '25mb';

/**
 * 生产入口（main.ts）与测试应用（test-support/test-app.ts）共用的 HTTP 配置，保证两边的路由和请求体处理一致：
 * - 所有请求先过 Host 检查（防 DNS 重绑定），放在最前面：被拒绝的请求不会触发请求体解析；
 * - JSON 请求体上限 {@link JSON_BODY_LIMIT}；
 * - 全局前缀 `api`，但 MCP 端点 `/mcp` 不带前缀（MCP 客户端配置的是 `http://127.0.0.1:3000/mcp`）。
 */
export function configureApp(
  app: NestExpressApplication,
  lan?: LanAccess,
): void {
  app.use(hostCheckMiddleware);
  app.use(accessMiddleware(lan));
  // 在 JSON 解析和守卫之前设置，让无效输入的握手响应也不可缓存。
  app.use(
    '/api/mcp-view/consume',
    (_req: Request, res: Response, next: NextFunction) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
  );
  app.useBodyParser('raw', {
    type: SES_PACKAGE_MIME,
    limit: SES_PACKAGE_BODY_LIMIT,
  });
  app.useBodyParser('raw', {
    type: SES_TEMPLATE_MIME,
    limit: SES_TEMPLATE_BODY_LIMIT,
  });
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.setGlobalPrefix('api', {
    exclude: [
      { path: MCP_PATH, method: RequestMethod.ALL },
      { path: MCP_PATH + '/instance', method: RequestMethod.GET },
    ],
  });
}
