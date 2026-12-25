import type { Log } from '../log.js';
import type { Mail, Mailer } from './mailer.js';

/** Writes each mail to the server's log, address and code included, and sends none: for development and a
 *  test server, whose operator reads the codes there. */
export class LogMailer implements Mailer {
  constructor(private readonly log: Log) {}

  async send({ to, subject, text }: Mail): Promise<void> {
    this.log('mail', { to, subject, text });
  }
}
