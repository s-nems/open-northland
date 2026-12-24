import { randomBytes, type ScryptOptions, scrypt, timingSafeEqual } from 'node:crypto';
import { PASSWORD_LENGTH, type PasswordProblem } from '@open-northland/data';
import { COMMON_PASSWORDS } from './common-passwords.js';
import { accountNameKey } from './name-key.js';

/** scrypt's price: memory is `128 * N * r` bytes, time grows with all three. */
export interface PasswordCost {
  readonly N: number;
  readonly r: number;
  readonly p: number;
}

/** 32 MiB and about a fifth of a second on a current desktop core. */
export const PASSWORD_COST: PasswordCost = { N: 2 ** 15, r: 8, p: 3 };
const SCRYPT_BLOCK_BYTES = 128;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
/** Hashes at once: two leave half of Node's four pool threads to file work. */
const MAX_HASHES = 2;
/** Requests waiting for a hash, a few seconds of work; more are told to come back. */
const MAX_WAITING = 16;
/** One character over and over, or two in turn. */
const REPEATED = /^(..?)\1+.?$/su;
const STORED = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/;

/** Every hash slot is taken and the queue is full. */
export class HashingBusyError extends Error {}

type Scrypt = (
  password: string,
  salt: Buffer,
  length: number,
  options: ScryptOptions,
  done: (error: Error | null, hash: Buffer) => void,
) => void;

export interface PasswordHasherOptions {
  /** Cheaper for tests. A deployment cannot set it. */
  readonly cost?: PasswordCost;
  readonly scrypt?: Scrypt;
}

/** Hashes passwords a few at a time and stores the cost with each, so it can be raised later. */
export class PasswordHasher {
  private readonly cost: PasswordCost;
  private readonly scrypt: Scrypt;
  /** Compared with when there is nothing to compare with; no password hashes to random bytes. */
  private readonly nobody: string;
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(options: PasswordHasherOptions = {}) {
    this.cost = options.cost ?? PASSWORD_COST;
    this.scrypt = options.scrypt ?? scrypt;
    this.nobody = stored(this.cost, randomBytes(SALT_BYTES), randomBytes(HASH_BYTES));
  }

  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    return stored(this.cost, salt, await this.derive(password, salt, this.cost));
  }

  /** Whether `password` made `hash`. Without a hash it is never right and takes the same time, so an
   *  answer does not tell an unknown name from a wrong password. */
  async verify(password: string, hash: string | null): Promise<boolean> {
    const [, N, r, p, salt = '', expected = ''] = STORED.exec(hash ?? this.nobody) ?? [];
    const cost = { N: Number(N), r: Number(r), p: Number(p) };
    const derived = await this.derive(password, Buffer.from(salt, 'base64url'), cost);
    const wanted = Buffer.from(expected, 'base64url');
    return wanted.length === derived.length && timingSafeEqual(wanted, derived) && hash !== null;
  }

  /** Whether a hash was made at another cost and should be made again while its password is at hand. */
  isOutdated(hash: string): boolean {
    const { N, r, p } = this.cost;
    return !hash.startsWith(`scrypt$${N}$${r}$${p}$`);
  }

  private async derive(password: string, salt: Buffer, cost: PasswordCost): Promise<Buffer> {
    if (this.running < MAX_HASHES) this.running += 1;
    else if (this.waiting.length < MAX_WAITING) {
      // The hash that ends hands its slot over, so nobody slips in between.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else throw new HashingBusyError('too many passwords at once');
    try {
      return await new Promise<Buffer>((resolve, reject) => {
        const maxmem = 2 * SCRYPT_BLOCK_BYTES * cost.N * cost.r;
        this.scrypt(password.normalize('NFKC'), salt, HASH_BYTES, { ...cost, maxmem }, (error, hash) => {
          if (error === null) resolve(hash);
          else reject(error);
        });
      });
    } finally {
      const next = this.waiting.shift();
      if (next === undefined) this.running -= 1;
      else next();
    }
  }
}

function stored({ N, r, p }: PasswordCost, salt: Buffer, hash: Buffer): string {
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

/** Why `password` is no good for the account called `name`, or null. */
export function passwordProblem(password: string, name: string): PasswordProblem | null {
  const length = [...password].length;
  if (length < PASSWORD_LENGTH.min) return 'short';
  if (length > PASSWORD_LENGTH.max) return 'long';
  const plain = password.normalize('NFKC').toLowerCase();
  if (COMMON_PASSWORDS.has(plain) || REPEATED.test(plain)) return 'common';
  return accountNameKey(plain) === accountNameKey(name) ? 'likeName' : null;
}
