import { ConflictException } from '@nestjs/common';
import type { DocRef } from '@ses/shared';
import { z } from 'zod';
import type { DocumentService } from '../document/document.service';

export const viewRefSchema = z.strictObject({
  documentId: z.int().positive(),
  uid: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});

export const viewNonceSchema = z.string().regex(/^[A-Za-z0-9_-]{16,128}$/);

export async function findViewDocument(
  documents: DocumentService,
  ref: DocRef,
) {
  const doc = await documents.findOne(ref.documentId);
  if (doc.uid !== ref.uid) {
    throw new ConflictException({
      code: 'view-identity-mismatch',
      message: '文档身份已变化，请重新打开文档。',
    });
  }
  return doc;
}
