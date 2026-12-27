import type { WireCommand } from '@open-northland/net-protocol';

const measured = new WeakMap<WireCommand['envelope'], number>();

/** The size of an order as JSON. Measured once: several budgets ask for it, and that of an army takes 34 KB. */
export function orderBytes(envelope: WireCommand['envelope']): number {
  const known = measured.get(envelope);
  if (known !== undefined) return known;
  const bytes = Buffer.byteLength(JSON.stringify(envelope));
  measured.set(envelope, bytes);
  return bytes;
}
