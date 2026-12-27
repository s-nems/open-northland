import type { Mail, Mailer } from './mailer.js';

/** Failures in a row that mean mail is broken: one alone may be an address its provider refuses. */
const FAILING_AFTER = 3;

/** What `/healthz` shows of mail. */
export interface MailHealth {
  /** The last mails did not go out, until one does. */
  readonly failing: boolean;
}

/** Sends through `mailer` and remembers whether the last mails went. */
export class WatchedMailer implements Mailer {
  private failures = 0;

  constructor(private readonly mailer: Mailer) {}

  async send(mail: Mail): Promise<void> {
    try {
      await this.mailer.send(mail);
      this.failures = 0;
    } catch (error) {
      this.failures += 1;
      throw error;
    }
  }

  health(): MailHealth {
    return { failing: this.failures >= FAILING_AFTER };
  }
}
