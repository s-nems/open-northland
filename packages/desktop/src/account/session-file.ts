import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** The account signed in on this machine, in the profile. */
export const ACCOUNT_FILE = 'account.json';
const ACCOUNT_FILE_VERSION = 1;
/** Whoever has the token is signed in as the player. */
const OWNER_ONLY = 0o600;

export interface ShellSession {
  /** The address that gave the token. */
  readonly server: string;
  readonly token: string;
}

/** The system's own encryption, as far as the file uses it (Electron's `safeStorage`). */
export interface SystemVault {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(sealed: Buffer): Promise<{ readonly result: string }>;
}

export interface SessionFile {
  /** Null without one this build and this system user can read. */
  read(): Promise<ShellSession | null>;
  /** Null forgets it. */
  write(session: ShellSession | null): Promise<void>;
}

interface Stored {
  readonly version: typeof ACCOUNT_FILE_VERSION;
  readonly server: string;
  /** The token in base64 as the system encrypted it, or as it is where the system has no encryption,
   *  which some Linux desktops lack. */
  readonly token: string;
  readonly sealed: boolean;
}

function parseStored(text: string): Stored | null {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) return null;
  const { version, server, token, sealed } = raw as Record<string, unknown>;
  return version === ACCOUNT_FILE_VERSION &&
    typeof server === 'string' &&
    typeof token === 'string' &&
    typeof sealed === 'boolean'
    ? { version, server, token, sealed }
    : null;
}

export function createSessionFile(path: string, vault: SystemVault): SessionFile {
  return {
    async read() {
      try {
        const stored = parseStored(await readFile(path, 'utf8'));
        if (stored === null) return null;
        const { server, token, sealed } = stored;
        if (!sealed) return { server, token };
        const { result } = await vault.decryptStringAsync(Buffer.from(token, 'base64'));
        return { server, token: result };
      } catch {
        // No file, a damaged one, or a keychain that refused: the player signs in again.
        return null;
      }
    },
    async write(session) {
      if (session === null) {
        await rm(path, { force: true });
        return;
      }
      const { server, token } = session;
      const sealed = await vault.isAsyncEncryptionAvailable();
      const kept = sealed ? (await vault.encryptStringAsync(token)).toString('base64') : token;
      const stored: Stored = { version: ACCOUNT_FILE_VERSION, server, token: kept, sealed };
      const staged = `${path}.tmp`;
      await mkdir(dirname(path), { recursive: true });
      await writeFile(staged, JSON.stringify(stored), { mode: OWNER_ONLY });
      await rename(staged, path);
    },
  };
}
