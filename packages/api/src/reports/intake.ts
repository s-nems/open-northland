export const GZIP_MAGIC = [0x1f, 0x8b] as const;

/** Why an upload was refused before it reached the store; the HTTP status follows from it. */
export type IntakeFailure =
  | 'too-large'
  | 'not-gzip'
  | 'inflated-too-large'
  | 'corrupt'
  | 'invalid'
  /** Decoding ran out of its worker's memory or time. */
  | 'too-complex';

export class IntakeError extends Error {
  constructor(readonly reason: IntakeFailure) {
    super(reason);
  }
}

export function isGzip(body: Uint8Array): boolean {
  return body[0] === GZIP_MAGIC[0] && body[1] === GZIP_MAGIC[1];
}
