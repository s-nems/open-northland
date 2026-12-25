/** One mail in both forms. It holds no link: players must not learn to click one. */
export interface Mail {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /** The pictures `html` shows by `cid:<id>`. */
  readonly images: readonly MailImage[];
}

export interface MailImage {
  readonly id: string;
  readonly filename: string;
  readonly type: string;
  readonly base64: string;
}

/** A way to send one mail. It throws when the mail was not taken, with a message that may be logged. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}
