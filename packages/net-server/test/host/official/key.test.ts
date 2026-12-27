import { createPublicKey, sign, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KEY_FILE, relayKey } from '../../../src/host/official/key.js';

const PERMISSION_BITS = 0o777;

describe('relay key', () => {
  const dirs: string[] = [];
  const directory = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'on-relay-key-'));
    dirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('makes one key on the first start and keeps it, its public half checking what it signs', () => {
    const dir = join(directory(), 'ranked');
    const made = relayKey(dir);
    const kept = relayKey(dir);
    expect(kept.publicKey).toBe(made.publicKey);
    const text = Buffer.from('a request');
    const publicKey = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: made.publicKey },
      format: 'jwk',
    });
    expect(verify(null, text, publicKey, sign(null, text, kept.privateKey))).toBe(true);
  });

  it.skipIf(process.platform === 'win32')('lets nobody else read the key', () => {
    const dir = directory();
    relayKey(dir);
    expect(statSync(join(dir, KEY_FILE)).mode & PERMISSION_BITS).toBe(0o600);
  });

  it('stops at a file that holds no key of its kind, and leaves it as it was', () => {
    const dir = directory();
    writeFileSync(join(dir, KEY_FILE), 'not a key');
    expect(() => relayKey(dir)).toThrow(/holds no private key/);
    expect(readFileSync(join(dir, KEY_FILE), 'utf8')).toBe('not a key');
  });
});
