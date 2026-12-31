import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { TLSSocket } from 'node:tls';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { RequestHandler, Response } from 'express';
import { isLoopbackAddress } from '../mcp/mcp-access';

type Role = 'reader' | 'editor';

function readPem(env: NodeJS.ProcessEnv, key: string): Buffer {
  const file = env[key]?.trim();
  if (!file || !isAbsolute(file)) throw new Error(key);
  return readFileSync(file);
}

/** 启动时一次性加载。信任链和授权名单必须同时满足。 */
export function loadLanAccess(env: NodeJS.ProcessEnv) {
  const roles = new Map<string, Role>();
  function add(list: string | undefined, role: Role) {
    if (!list?.trim()) return;
    for (const item of list.split(',')) {
      const value = item.trim();
      if (!/^(?:[a-f\d]{64}|(?:[a-f\d]{2}:){31}[a-f\d]{2})$/i.test(value))
        throw new Error('Invalid client fingerprint');
      const fingerprint = value.replaceAll(':', '').toUpperCase();
      if (roles.has(fingerprint)) throw new Error('Duplicate client');
      roles.set(fingerprint, role);
    }
  }
  add(env.SES_LAN_READERS, 'reader');
  add(env.SES_LAN_EDITORS, 'editor');
  if (!roles.size) throw new Error('Missing LAN permissions');
  const key = readPem(env, 'SES_LAN_SERVER_KEY');
  const cert = readPem(env, 'SES_LAN_SERVER_CERT');
  const ca = readPem(env, 'SES_LAN_CLIENT_CA');
  if (!new X509Certificate(ca).ca) throw new Error('Invalid client CA');
  return {
    roles,
    httpsOptions: {
      key,
      cert,
      ca,
      requestCert: true,
      rejectUnauthorized: true,
    },
  };
}

export type LanAccess = ReturnType<typeof loadLanAccess>;

/** 只从当前请求的授权结果取值，未明确授予写权限时禁止读操作回写。 */
export const CanWriteDocuments = createParamDecorator(
  (_data: unknown, context: ExecutionContext): boolean =>
    context.switchToHttp().getResponse<Response>().locals.canWriteDocuments ===
    true,
);

/** 两个端口共用，先于正文解析、静态资源和 SSE。只信任实际套接字。 */
export function accessMiddleware(lan?: LanAccess): RequestHandler {
  return (req, res, next) => {
    const { socket, headers, method, path } = req;
    const deny = (message = '没有访问权限') => {
      res.status(403).json({ statusCode: 403, message });
    };
    if (!lan) {
      if (!isLoopbackAddress(socket.remoteAddress))
        return deny('只接受来自本机的连接');
      res.locals.canWriteDocuments = true;
      return next();
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
    if (!(socket instanceof TLSSocket) || !socket.authorized) return deny();
    const fingerprint = socket.getPeerCertificate().fingerprint256;
    const role = fingerprint && lan.roles.get(fingerprint.replaceAll(':', ''));
    if (!role) return deny();

    // 浏览器会自动提供已选择的证书，共享模式只支持同源页面。
    const site = headers['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return deny();
    if (
      headers.origin !== undefined &&
      headers.origin !== 'https://' + headers.host
    )
      return deny();

    const read = method === 'GET' || method === 'HEAD';
    const canWrite = role === 'editor';
    if (!read && !canWrite) return deny();
    res.locals.canWriteDocuments = canWrite;
    // 仅向共享客户端开放文档工作流。系统管理、MCP 和新 API 默认关闭。
    if (/^\/api\/(documents|templates|versions|convert)(?:\/|$)/i.test(path))
      return next();
    if (read && !/^\/(?:api|mcp)(?:\/|$)/i.test(path)) return next();
    return deny();
  };
}
