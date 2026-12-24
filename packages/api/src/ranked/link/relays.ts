import { createPublicKey, type KeyObject } from 'node:crypto';
import type { RankedRegion } from '@open-northland/data';

/** A relay of the operator's that may play ranked matches. */
export interface OfficialRelay {
  /** The name it signs its requests with, such as `eu`. */
  readonly id: string;
  readonly region: RankedRegion;
  /** The WebSocket address players join it at. */
  readonly url: string;
  /** The raw Ed25519 key in base64url, as the relay logs it at start. */
  readonly publicKey: string;
}

/** A raw Ed25519 public key as Node checks signatures with it. */
export function publicKeyOf(raw: string): KeyObject {
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw }, format: 'jwk' });
}
