/** One mail in both forms. It holds no link: players must not learn to click one. */
export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

/** A way to send one mail. It throws when the mail was not taken, with a message that may be logged. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}
