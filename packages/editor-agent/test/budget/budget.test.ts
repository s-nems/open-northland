import { describe, expect, it } from 'vitest';
import { cappedReply, HARD_CAP_CHARS } from '../../src/budget/budget.js';

describe('the hard cap', () => {
  it('cuts a reply past it and says so', () => {
    const reply = cappedReply({ text: 'y'.repeat(HARD_CAP_CHARS * 2), isError: false });
    expect(reply.text.length).toBe(HARD_CAP_CHARS);
    expect(reply.text).toMatch(/cut at the 45,000-character cap; narrow the call\]$/);
  });
});
