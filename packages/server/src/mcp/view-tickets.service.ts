import { randomBytes } from 'node:crypto';
import type { DocRef, ViewTicket } from '@ses/shared';
import { z } from 'zod';
import { viewNonceSchema, viewRefSchema } from './view-identity';

const LIFETIME_MS = 60_000;
const MAX_TICKETS_PER_SESSION = 16;

export const viewTicketSchema = viewRefSchema.extend({
  nonce: viewNonceSchema,
  viewToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  expiresAt: z.int().positive(),
});

export class ViewTicketsService {
  private readonly tickets = new Map<
    string,
    { sessionId: string; ticket: ViewTicket }
  >();

  constructor(private readonly now: () => number) {}

  issue(ref: DocRef, sessionId: string, nonce: string): ViewTicket {
    const now = this.now();
    let oldest: string | undefined;
    let count = 0;
    for (const [key, entry] of this.tickets) {
      if (entry.ticket.expiresAt <= now) {
        this.tickets.delete(key);
      } else if (entry.sessionId === sessionId) {
        oldest ??= key;
        count++;
      }
    }
    if (count >= MAX_TICKETS_PER_SESSION && oldest) this.tickets.delete(oldest);

    const viewToken = randomBytes(32).toString('base64url');
    const ticket = {
      documentId: ref.documentId,
      uid: ref.uid,
      nonce,
      viewToken,
      expiresAt: now + LIFETIME_MS,
    };
    this.tickets.set(viewToken, { sessionId, ticket });
    return { ...ticket };
  }

  consume(ticket: ViewTicket): boolean {
    const entry = this.tickets.get(ticket.viewToken);
    if (!entry) return false;
    // 检查和删除在同一同步调用内完成。失败的握手也须重新取票。
    this.tickets.delete(ticket.viewToken);
    const saved = entry.ticket;
    return (
      saved.expiresAt > this.now() &&
      saved.expiresAt === ticket.expiresAt &&
      saved.documentId === ticket.documentId &&
      saved.uid === ticket.uid &&
      saved.nonce === ticket.nonce
    );
  }

  revokeSession(sessionId: string): void {
    for (const [token, entry] of this.tickets) {
      if (entry.sessionId === sessionId) this.tickets.delete(token);
    }
  }
}
