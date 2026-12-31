import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import {
  TemplateService,
  parseApplyTemplateRequest,
  type ApplyTemplateToDocumentResult,
} from './template.service';

function requirePositiveId(id: number): number {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new BadRequestException('文档 id 必须是正整数');
  }
  return id;
}

@Controller('documents')
export class DocumentTemplateController {
  constructor(private readonly templates: TemplateService) {}

  /** POST /api/documents/:id/apply-template：给已有文档套用或切换模板（无损保留正文与前言）。 */
  @Post(':id/apply-template')
  @HttpCode(HttpStatus.OK)
  applyTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ): Promise<ApplyTemplateToDocumentResult> {
    const request = parseApplyTemplateRequest(body);
    return this.templates.applyTemplateToDocument(
      requirePositiveId(id),
      request,
      {
        source: 'human',
      },
    );
  }
}
