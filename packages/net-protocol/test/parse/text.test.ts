import { describe, expect, it } from 'vitest';
import { parseClientMessage, parseServerMessage } from '../../src/index.js';

const parseServer = (value: unknown) =>
  parseServerMessage(value, () => {
    throw new Error('unexpected descriptor');
  });

describe('printable wire lines', () => {
  it.each(['\u2028', '\u2029'])('refuses Unicode line separator %j in chat and nicks', (separator) => {
    const text = `Ania${separator}Bartek`;
    expect(() => parseClientMessage({ kind: 'chat', text })).toThrow(/one printable line/);
    expect(() => parseServer({ kind: 'chat', from: 'Ania', text })).toThrow(/one printable line/);
    expect(() =>
      parseClientMessage({ kind: 'hello', protocol: 1, token: 'abcdefghijklmnop', nick: text }),
    ).toThrow(/one printable line/);
    expect(() => parseServer({ kind: 'welcome', protocol: 1, nick: text })).toThrow(/one printable line/);
  });

  it.each([
    ['a zero width space', '\u200b'],
    ['a direction override', '\u202e'],
    ['a direction isolate', '\u2066'],
    ['a byte order mark', '\ufeff'],
    ['a tag', '\u{e0041}'],
    ['a code point kept for an invisible character', '\u{e0080}'],
    ['a private one', '\ue000'],
    ['one that never will be a character', '\ufdd0'],
    ['half of a pair', '\ud800'],
    ['a control character', '\u0007'],
  ])('refuses %s', (_, hidden) => {
    expect(() => parseClientMessage({ kind: 'chat', text: `An${hidden}ia` })).toThrow(/one printable line/);
  });

  it('takes a character newer than its Unicode, which only the peer can draw', () => {
    // Unassigned as of Unicode 17.
    const nick = 'Ania\u{1faff}\u0378';
    expect(parseServer({ kind: 'welcome', protocol: 1, nick })).toMatchObject({ nick });
    expect(parseClientMessage({ kind: 'chat', text: nick })).toEqual({ kind: 'chat', text: nick });
  });

  it('trims ordinary surrounding whitespace and preserves accented and astral characters', () => {
    expect(parseClientMessage({ kind: 'chat', text: '  Cześć 😀  ' })).toEqual({
      kind: 'chat',
      text: 'Cześć 😀',
    });
    expect(parseServer({ kind: 'welcome', protocol: 1, nick: '  Łucja😀  ' })).toEqual({
      kind: 'welcome',
      protocol: 1,
      nick: 'Łucja😀',
    });
  });
});
