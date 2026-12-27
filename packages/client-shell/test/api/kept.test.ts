// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { awaitedCode, rememberedAccount } from '../../src/api/kept.js';

afterEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

it('keeps of an account its id and name alone, on this machine', () => {
  const ogar = { id: 'account-1', name: 'Ogar' };
  const whole = { ...ogar, email: 'o***@mail.example' };
  rememberedAccount.write(whole);
  expect(Object.values({ ...window.localStorage })).toEqual([JSON.stringify(ogar)]);
  expect(rememberedAccount.read()).toEqual(ogar);
  rememberedAccount.write(null);
  expect(window.localStorage).toHaveLength(0);
});

describe('the code on its way', () => {
  const email = 'ogar@mail.example';

  it.each([{ for: 'signUp', name: 'Ogar', email } as const, { for: 'reset', email } as const])(
    'is kept in the tab: $for',
    (code) => {
      const awaited = { code, key: 'key-1', endsAt: 1000 };
      awaitedCode.write(awaited);
      expect(window.localStorage).toHaveLength(0);
      expect(awaitedCode.read()).toEqual(awaited);
      awaitedCode.write(null);
      expect(window.sessionStorage).toHaveLength(0);
    },
  );

  it.each([
    '{',
    'null',
    '{"key":"key-1","endsAt":1}',
    `{"code":{"for":"signUp","email":"${email}"},"key":"k","endsAt":1}`,
  ])('is none where the tab holds %s', (text) => {
    awaitedCode.write({ code: { for: 'reset', email }, key: 'key-1', endsAt: 1000 });
    const [key = ''] = Object.keys({ ...window.sessionStorage });
    window.sessionStorage.setItem(key, text);
    expect(awaitedCode.read()).toBeNull();
  });
});
