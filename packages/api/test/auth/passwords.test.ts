import { describe, expect, it } from 'vitest';
import { HashingBusyError, PasswordHasher, passwordProblem } from '../../src/auth/passwords.js';

const CHEAP = { N: 16, r: 1, p: 1 };

describe('passwordProblem', () => {
  it('asks for eight characters nobody guesses first, and not the name', () => {
    expect(passwordProblem('siedem7', 'Snems')).toBe('short');
    expect(passwordProblem('🐂🐂🐂🐂🐂', 'Snems')).toBe('short');
    expect(passwordProblem('x'.repeat(257), 'Snems')).toBe('long');
    for (const common of ['Password1', 'zaq1@WSX', 'aaaaaaaaa', 'abababab']) {
      expect(passwordProblem(common, 'Snems'), common).toBe('common');
    }
    expect(passwordProblem('Snems_the_Ox', 'snemstheox')).toBe('likeName');
    expect(passwordProblem('ox and cart', 'Snems')).toBeNull();
    expect(passwordProblem('旧い船と牛二頭と港', 'Snems')).toBeNull();
  });
});

describe('PasswordHasher', () => {
  it('verifies a password against the cost stored with its hash', async () => {
    const old = new PasswordHasher({ cost: CHEAP });
    const hash = await old.hash('ox and cart');
    expect(hash).not.toBe(await old.hash('ox and cart'));
    const current = new PasswordHasher({ cost: { ...CHEAP, N: 32 } });
    expect(await current.verify('ox and cart', hash)).toBe(true);
    expect(await current.verify('ox and cort', hash)).toBe(false);
    expect(await current.verify('ox and cart', null)).toBe(false);
    expect([old.isOutdated(hash), current.isOutdated(hash)]).toEqual([false, true]);
  });

  it('reads a password the same from keyboards that compose accents differently', async () => {
    const hasher = new PasswordHasher({ cost: CHEAP });
    const hash = await hasher.hash('zażółć łódź'.normalize('NFC'));
    expect(await hasher.verify('zażółć łódź'.normalize('NFD'), hash)).toBe(true);
  });

  it('hashes two at once, queues some and refuses the rest, whether or not there is a hash', async () => {
    let running = 0;
    let most = 0;
    const hasher = new PasswordHasher({
      cost: CHEAP,
      scrypt: (_password, _salt, length, _options, done) => {
        running += 1;
        most = Math.max(most, running);
        setImmediate(() => {
          running -= 1;
          done(null, Buffer.alloc(length));
        });
      },
    });
    const outcome = (attempt: Promise<unknown>): Promise<string> =>
      attempt.then(
        () => 'done',
        (error: unknown) => (error instanceof HashingBusyError ? 'busy' : 'failed'),
      );
    const ends = await Promise.all(
      Array.from({ length: 30 }, (_, n) =>
        outcome(n % 2 === 0 ? hasher.hash('ox and cart') : hasher.verify('ox and cart', null)),
      ),
    );
    expect(most).toBe(2);
    expect(ends[0]).toBe('done');
    expect(ends.at(-1)).toBe('busy');
    expect(ends).not.toContain('failed');
    expect(await outcome(hasher.verify('ox and cart', null))).toBe('done');
  });
});
