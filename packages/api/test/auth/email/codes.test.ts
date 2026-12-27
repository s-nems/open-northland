import { describe, expect, it } from 'vitest';
import { MailedCodes } from '../../../src/auth/email/codes.js';
import { wrong } from '../../support/auth-fixture.js';

const MINUTE = 60_000;
const KEY = 'key';
const CODE = '012345';

describe('a mailed code', () => {
  let now = 0;
  let givenBack = 0;
  const holding = (): MailedCodes<string> => {
    now = givenBack = 0;
    const codes = new MailedCodes<string>(() => now);
    codes.hold(KEY, 'subject', CODE);
    return codes;
  };
  const check = (codes: MailedCodes<string>, typed: string) =>
    codes.check(KEY, typed, () => {
      givenBack += 1;
    });

  it('is good until it is spent, however it is spaced', () => {
    const codes = holding();
    expect([check(codes, CODE), check(codes, '012 345')]).toEqual(['subject', 'subject']);
    expect([codes.spend(KEY), codes.spend(KEY)]).toEqual([true, false]);
    expect(() => check(codes, CODE)).toThrow('codeEnded');
  });

  it('ends after 15 minutes', () => {
    const codes = holding();
    now = 15 * MINUTE - 1;
    expect(check(codes, CODE)).toBe('subject');
    now += 1;
    expect(codes.subject(KEY)).toBeNull();
    expect(() => check(codes, CODE)).toThrow('codeEnded');
  });

  it('ends with the fifth wrong try, and only a wrong one costs its client a try', () => {
    const codes = holding();
    for (let n = 0; n < 4; n++) expect(() => check(codes, wrong(CODE))).toThrow('wrongCode');
    expect(check(codes, CODE)).toBe('subject');
    expect(() => check(codes, wrong(CODE))).toThrow('wrongCode');
    expect(givenBack).toBe(1);
    expect(() => check(codes, CODE)).toThrow('codeEnded');
    expect(givenBack).toBe(2);
  });

  it('ends when another is sent in its place, which has its own tries', () => {
    const codes = holding();
    for (let n = 0; n < 4; n++) expect(() => check(codes, wrong(CODE))).toThrow('wrongCode');
    codes.hold(KEY, 'another', '543210');
    expect(() => check(codes, CODE)).toThrow('wrongCode');
    expect(check(codes, '543210')).toBe('another');
  });
});
