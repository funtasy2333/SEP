import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpException,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { DocRef } from '@ses/shared';
import type { Request } from 'express';
import { DocumentService } from '../document/document.service';
import { ALLOWED_ORIGINS, LocalWriteGuard } from '../system/local-write.guard';
import { McpAccessGuard } from './mcp-access';
import { findViewDocument } from './view-identity';
import { ViewTicketsService, viewTicketSchema } from './view-tickets.service';

const invalidTicket = () =>
  new ForbiddenException('视图票据无效，请重新握手。');

// WorkBuddy 5.13.2 的同源 POST 缺少 Origin。只在直连编辑器的票据兑换
// 请求上核对浏览器来源，不信任代理转发头，也不为显式无效的 Origin 兜底。
function isSameOriginEditorFetch({ headers }: Request): boolean {
  const target = 'http://' + headers.host;
  const referrer = headers.referer;
  if (
    headers.origin !== undefined ||
    headers['sec-fetch-site'] !== 'same-origin' ||
    headers['sec-fetch-mode'] !== 'same-origin' ||
    !ALLOWED_ORIGINS.includes(target) ||
    !referrer?.startsWith(target + '/') ||
    !URL.canParse(referrer)
  ) {
    return false;
  }
  return new URL(referrer).origin === target;
}

@Controller('mcp-view')
@UseGuards(McpAccessGuard, LocalWriteGuard)
export class ViewTicketController {
  constructor(
    private readonly tickets: ViewTicketsService,
    private readonly documents: DocumentService,
  ) {}

  @Post('consume')
  @HttpCode(200)
  async consume(
    @Req() request: Request,
    @Body() body: unknown,
  ): Promise<DocRef> {
    // LocalWriteGuard 已校验显式 Origin 和 JSON 类型。
    if (!request.headers.origin && !isSameOriginEditorFetch(request)) {
      throw invalidTicket();
    }
    const parsed = viewTicketSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException('视图票据格式无效。');
    const ticket = parsed.data;
    if (!this.tickets.consume(ticket)) throw invalidTicket();

    const ref = { documentId: ticket.documentId, uid: ticket.uid };
    try {
      await findViewDocument(this.documents, ref);
    } catch (error) {
      if (
        error instanceof HttpException &&
        [404, 409].includes(error.getStatus())
      )
        throw invalidTicket();
      throw error;
    }
    return ref;
  }
}
