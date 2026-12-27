/** A `Uint8Array` from explicit byte values - the terse builder for hand-built byte runs in fixtures. */
export const bytesOf = (...vals: number[]): Uint8Array => Uint8Array.from(vals);

/** Little-endian u32 as 4 bytes - the byte order every Cultures container stores integers in. */
export const le32 = (v: number): number[] => [
  v & 0xff,
  (v >>> 8) & 0xff,
  (v >>> 16) & 0xff,
  (v >>> 24) & 0xff,
];

/** A {@link le32} appender bound to one byte array under construction, for hand-built container headers. */
export const u32Into =
  (out: number[]) =>
  (v: number): void => {
    out.push(...le32(v));
  };

/** Little-endian writer that grows as it is appended to, for the container encoders. */
export class ByteWriter {
  private readonly out: number[] = [];

  /** The low 32 bits of `v`, so a negative i32 field writes as its two's complement. */
  u32(v: number): void {
    this.out.push(...le32(v));
  }

  bytes(b: Uint8Array): void {
    for (const byte of b) this.out.push(byte);
  }

  result(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}
