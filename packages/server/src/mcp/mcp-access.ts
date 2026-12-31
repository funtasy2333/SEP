import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  isAllowedHost,
  LOCAL_HOSTNAME,
  LOOPBACK_IPV4,
  matchesLocalAuthority,
} from '../common/allowed-host';

// 判断 Host 的纯函数在 common/allowed-host.ts（全局 Host 检查也用它）；这里转出，保持原有导入路径可用。
export { isAllowedHost };

/**
 * MCP 端点的访问控制（本地部署没有鉴权，改为只接受本机连接；浏览器发来的请求还必须来自本机页面）。三条都必须满足：
 *
 * 1. 连接来自回环地址。共享模式由全局中间件提前拒绝，守卫仍独立检查实际连接；
 * 2. Host 头是 localhost / 127.0.0.1 / [::1]（端口任意）：防 DNS 重绑定——攻击者的域名解析到 127.0.0.1 后，
 *    浏览器发出的请求仍带着攻击者的域名；
 * 3. 有 Origin 头时，它必须是上述三者之一（http 协议，端口任意）：防本机浏览器里的其他网页跨站调用。
 *    没有 Origin 头（非浏览器客户端，如 Claude Code）放行。
 *
 * 下面的判断函数都是纯函数，只做精确匹配：不做子串或后缀匹配（`localhost.evil.com`、
 * `127.0.0.1.nip.io` 必须被拒绝）。
 */

const IPV4_MAPPED_PREFIX = '::ffff:';

const ORIGIN_PATTERN = new RegExp(
  `^http://${LOCAL_HOSTNAME}(?::(\\d{1,5}))?$`,
  'i',
);

/**
 * 套接字的对端地址是否为回环地址：127.0.0.0/8、`::1`，或 IPv4 映射形式（`::ffff:127.x.x.x`，
 * 双栈监听时 Node 对 IPv4 连接给出的形式）。地址缺失（连接已断开）视为非回环。
 */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const lower = address.toLowerCase();
  if (lower === '::1') return true;
  const ipv4 = lower.startsWith(IPV4_MAPPED_PREFIX)
    ? lower.slice(IPV4_MAPPED_PREFIX.length)
    : lower;
  return LOOPBACK_IPV4.test(ipv4);
}

/**
 * Origin 头是否可接受：没有 Origin（`undefined`）放行；有则必须是 `http://localhost`、
 * `http://127.0.0.1` 或 `http://[::1]`（端口任意）。`null`、空字符串、https 与带路径的值都拒绝。
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  return origin === undefined || matchesLocalAuthority(origin, ORIGIN_PATTERN);
}

export type McpAccessDenial =
  | 'non-loopback-address'
  | 'invalid-host'
  | 'invalid-origin';

const DENIAL_MESSAGES: Record<McpAccessDenial, string> = {
  'non-loopback-address': 'MCP 端点只接受来自本机的连接',
  'invalid-host': 'MCP 端点只接受 Host 为 localhost、127.0.0.1 或 [::1] 的请求',
  'invalid-origin':
    'MCP 端点拒绝来自非本机页面的跨站请求（Origin 必须是 http://localhost、http://127.0.0.1 或 http://[::1]）',
};

export interface McpAccessRequest {
  remoteAddress: string | undefined;
  host: string | undefined;
  origin: string | undefined;
}

/** 依次检查三条规则，返回第一条被违反的；全部满足返回 `null`。 */
export function checkMcpAccess(
  request: McpAccessRequest,
): McpAccessDenial | null {
  if (!isLoopbackAddress(request.remoteAddress)) return 'non-loopback-address';
  if (!isAllowedHost(request.host)) return 'invalid-host';
  if (!isAllowedOrigin(request.origin)) return 'invalid-origin';
  return null;
}

/**
 * 守卫：不满足访问控制的请求一律 403。日志只记录被拒绝的原因，不记录地址、Host 或 Origin 的值。
 * 全局连接和角色检查先于正文解析，MCP 守卫在解析后执行。
 */
@Injectable()
export class McpAccessGuard implements CanActivate {
  private readonly logger = new Logger(McpAccessGuard.name);

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const denial = checkMcpAccess({
      remoteAddress: req.socket.remoteAddress,
      host: req.headers.host,
      origin: req.headers.origin,
    });
    if (denial === null) return true;
    this.logger.warn(`已拒绝 MCP 请求（${denial}）`);
    throw new ForbiddenException(DENIAL_MESSAGES[denial]);
  }
}
