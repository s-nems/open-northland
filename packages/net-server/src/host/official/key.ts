import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const KEY_FILE = 'relay-key.pem';
const KEY_TYPE = 'ed25519';
const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIR = 0o700;

/** What proves this relay to the accounts server, which lists the public half. */
export interface RelayKey {
  readonly privateKey: KeyObject;
  /** The 32 bytes of the public key as base64url, the form the server's configuration takes. */
  readonly publicKey: string;
}

/**
 * The relay's key in `dir`, made there on the first start. A file that holds no such key stops the start:
 * a new key in its place would be one the accounts server does not know.
 */
export function relayKey(dir: string): RelayKey {
  mkdirSync(dir, { recursive: true, mode: OWNER_ONLY_DIR });
  const path = join(dir, KEY_FILE);
  const pem = readKeyFile(path) ?? makeKeyFile(path);
  let privateKey: KeyObject;
  try {
    privateKey = createPrivateKey(pem);
  } catch {
    throw new Error(`${path} holds no private key`);
  }
  if (privateKey.asymmetricKeyType !== KEY_TYPE) throw new Error(`${path} holds no Ed25519 key`);
  const { x } = createPublicKey(privateKey).export({ format: 'jwk' });
  if (x === undefined) throw new Error(`${path} gives no public key`);
  return { privateKey, publicKey: x };
}

function readKeyFile(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

/** Written whole beside its place first, so a start cut short leaves no half of a key there. */
function makeKeyFile(path: string): string {
  const { privateKey } = generateKeyPairSync(KEY_TYPE);
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, pem, { mode: OWNER_ONLY_FILE, flush: true });
  renameSync(temporary, path);
  return pem;
}
