import { generateKeyPairSync } from 'node:crypto';
import { chmod, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openTicketKey } from '../../../src/ranked/tickets/ticket-key.js';

let dir: string;
let path: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'on-api-key-'));
  path = join(dir, 'key.pem');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const pemOf = (type: 'ed25519' | 'x25519'): string => {
  // The two overloads take one literal each.
  const pair = type === 'ed25519' ? generateKeyPairSync('ed25519') : generateKeyPairSync('x25519');
  return pair.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
};
const modeOf = async (): Promise<number> => (await stat(path)).mode & 0o777;

it('makes a key only its owner can read and keeps it', async () => {
  const { publicKey } = openTicketKey(path);
  expect(await modeOf()).toBe(0o600);
  expect(await readdir(dir)).toEqual(['key.pem']);
  expect(openTicketKey(path).publicKey).toBe(publicKey);
});

it('takes the key an operator puts there and closes it to others', async () => {
  const { publicKey } = openTicketKey(path);
  await writeFile(path, pemOf('ed25519'));
  await chmod(path, 0o644);
  expect(openTicketKey(path).publicKey).not.toBe(publicKey);
  expect(await modeOf()).toBe(0o600);
});

it.each([['no key at all'], [pemOf('x25519')]])('refuses a file it cannot sign with', async (text) => {
  await writeFile(path, text);
  expect(() => openTicketKey(path)).toThrow(/holds no key for tickets/);
});
