import { setImmediate } from 'node:timers/promises';
import { errorMessage, type Log } from '../log.js';
import type { Mail, Mailer } from './mailer.js';

/** Sends mail behind the answer that caused it, so the time an answer takes does not tell whether a mail
 *  went out. */
export class Outbox {
  private readonly sending = new Set<Promise<void>>();

  constructor(private readonly log: Log) {}

  post(mailer: Mailer, mail: Mail): void {
    const sent = setImmediate()
      .then(() => mailer.send(mail))
      .catch((error: unknown) => this.log('mail not sent', { error: errorMessage(error) }))
      .finally(() => this.sending.delete(sent));
    this.sending.add(sent);
  }

  /** Waits for the mails on their way. */
  async idle(): Promise<void> {
    await Promise.all(this.sending);
  }
}
