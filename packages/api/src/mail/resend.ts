import { askService, type OutgoingFetch } from '../http/outgoing.js';
import type { Mail, Mailer } from './mailer.js';

const EMAILS = 'https://api.resend.com/emails';

export interface MailConfig {
  /** The provider's key for this server. */
  readonly key: string;
  /** Who the mail is from: an address of a domain the provider verified, a name before it or not. */
  readonly from: string;
}

/** Sends through the HTTP interface of Resend. */
export class ResendMailer implements Mailer {
  constructor(
    private readonly config: MailConfig,
    private readonly fetch: OutgoingFetch,
  ) {}

  async send({ to, subject, text, html, images }: Mail): Promise<void> {
    await askService(this.fetch, EMAILS, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.config.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: this.config.from,
        to: [to],
        subject,
        text,
        html,
        attachments: images.map(({ id, filename, type, base64 }) => ({
          content: base64,
          filename,
          content_type: type,
          content_id: id,
        })),
      }),
    });
  }
}
