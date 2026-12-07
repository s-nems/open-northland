/** The first UTF-16 units UTF-8 writes in two and in three bytes. */
const UTF8_TWO = 0x80;
const UTF8_THREE = 0x800;
const HIGH_SURROGATES = { first: 0xd800, last: 0xdbff } as const;
const LOW_SURROGATES = { first: 0xdc00, last: 0xdfff } as const;

const within = (unit: number, range: { readonly first: number; readonly last: number }): boolean =>
  unit >= range.first && unit <= range.last;

/**
 * The bytes `text` takes as UTF-8, the unit the format's caps count: one for a unit below `UTF8_TWO`,
 * two below `UTF8_THREE`, four for a surrogate pair and three for any other unit, a lone surrogate
 * counted as the replacement character an encoder writes for it.
 */
export function utf8Bytes(text: string): number {
  let bytes = 0;
  for (let at = 0; at < text.length; at++) {
    const unit = text.charCodeAt(at);
    if (unit < UTF8_TWO) bytes += 1;
    else if (unit < UTF8_THREE) bytes += 2;
    else if (within(unit, HIGH_SURROGATES) && within(text.charCodeAt(at + 1), LOW_SURROGATES)) {
      bytes += 4;
      at++;
    } else bytes += 3;
  }
  return bytes;
}
