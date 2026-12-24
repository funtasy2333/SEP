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
import { LocalWriteGuard } from '../system/local-write.guard';
import { McpAccessGuard } from './mcp-access';
import { findViewDocument } from './view-identity';
import { ViewTicketsService, viewTicketSchema } from './view-tickets.service';

const invalidTicket = () =>
  new ForbiddenException('视图票据无效，请重新握手。');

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
    // LocalWriteGuard 已检查非空 Origin 的来源和媒体类型。握手额外要求浏览器来源。
    if (!request.headers.origin) throw invalidTicket();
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
