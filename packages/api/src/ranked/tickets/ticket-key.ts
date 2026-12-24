import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { chmodSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isMissing } from '../../store.js';

/** Where the key lives, beside the database. */
export const TICKET_KEY_NAME = 'ranked-ticket-key.pem';
const KEY_TYPE = 'ed25519';
/** Whoever reads the key can play as any account. */
const OWNER_ONLY = 0o600;

/** The key that signs tickets. The relays get its public half with every sync. */
export class TicketKey {
  /** The raw public key in base64url. */
  readonly publicKey: string;

  constructor(private readonly key: KeyObject) {
    const { x } = createPublicKey(key).export({ format: 'jwk' });
    if (key.asymmetricKeyType !== KEY_TYPE || x === undefined) throw new Error('it is no Ed25519 key');
    this.publicKey = x;
  }

  /** The payload and its signature, as `splitTicket` takes them apart. */
  seal(payload: object): string {
    const text = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${text}.${sign(null, Buffer.from(text), this.key).toString('base64url')}`;
  }
}

/**
 * Reads the key at `path`, or makes one there on the first start. An operator replaces it by putting another
 * in its place or by deleting it, and starting the server again; only tickets under way are lost. A file that
 * cannot serve stops the start, so a mistake is not papered over with a new key.
 */
export function openTicketKey(path: string): TicketKey {
  let pem: string;
  try {
    pem = readFileSync(path, 'utf8');
  } catch (error) {
    if (!isMissing(error)) throw error;
    pem = makeKey(path);
  }
  // One an operator copied here may be open to other users.
  chmodSync(path, OWNER_ONLY);
  try {
    return new TicketKey(createPrivateKey(pem));
  } catch (error) {
    throw new Error(`${path} holds no key for tickets: ${error instanceof Error ? error.message : error}`);
  }
}

/** Written whole beside its place first, so a start cut short leaves no half of a key there. */
function makeKey(path: string): string {
  const { privateKey } = generateKeyPairSync(KEY_TYPE);
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, pem, { mode: OWNER_ONLY, flush: true });
  renameSync(temporary, path);
  return pem;
}
