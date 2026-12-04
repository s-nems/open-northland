import { describe, expect, it } from 'vitest';
import { MAX_BATCH_OPS, MAX_KEY_CHARS, parseCall, parseOp } from '../../src/edits/envelope.js';

const textOp = { op: 'create', type: 'text', value: { pol: 'Witaj' } };
const callOf = (count: number) => ({ note: 'Many', ops: Array.from({ length: count }, () => textOp) });

describe('the envelope of apply_edits', () => {
  it('takes as many ops as a call takes and refuses one more, saying how to split it', () => {
    expect(parseCall(callOf(MAX_BATCH_OPS)).ok).toBe(true);

    const refused = parseCall(callOf(MAX_BATCH_OPS + 1));

    expect(refused).toMatchObject({
      ok: false,
      ops: MAX_BATCH_OPS + 1,
      problems: [
        {
          path: ['ops'],
          code: 'tooManyOps',
          message: `got ${MAX_BATCH_OPS + 1} ops. A call takes at most ${MAX_BATCH_OPS}: split the batch into calls of at most ${MAX_BATCH_OPS} ops, each its own undo step.`,
        },
      ],
    });
  });

  it('refuses an id, a name or a type past the key length by its length, quoting none of it', () => {
    const long = 'r'.repeat(MAX_KEY_CHARS + 1);

    const id = parseOp({ op: 'delete', type: 'rule', id: long }, 0);
    const named = parseOp({ op: 'create', type: 'folder', as: `$${long}` }, 1);
    const typed = parseOp({ op: 'delete', type: long, id: 'r1' }, 2);
    const key = parseOp({ op: 'delete', type: 'rule', id: 'r1', [long]: 1 }, 3);

    expect([id, named, typed, key].map((each) => (each.ok ? [] : each.problems))).toEqual([
      [
        {
          path: ['ops', 0, 'id'],
          code: 'tooLong',
          message: `got ${MAX_KEY_CHARS + 1} characters. id takes the id of the entity, or the $name of one this batch creates where the op allows it, of at most ${MAX_KEY_CHARS} characters.`,
        },
      ],
      [expect.objectContaining({ path: ['ops', 1, 'as'], code: 'tooLong' })],
      [expect.objectContaining({ path: ['ops', 2, 'type'], code: 'tooLong' })],
      [
        expect.objectContaining({
          path: ['ops', 3, long],
          code: 'unknownKey',
          message: expect.stringMatching(/^got key "r+…\. Keys: /u),
        }),
      ],
    ]);
  });
});
