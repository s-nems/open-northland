import { describe, expect, it } from 'vitest';
import { checkAccountName } from '../../../src/schema/account/name.js';

const problemOf = (raw: string): string | null => {
  const checked = checkAccountName(raw);
  return checked.ok ? null : checked.problem;
};
const nameOf = (raw: string): string | null => {
  const checked = checkAccountName(raw);
  return checked.ok ? checked.name : null;
};

describe('checkAccountName', () => {
  it('takes letters of any living script, digits and single separators', () => {
    const names = [
      'Snems',
      'Zażółć_1',
      'xX小明Xx',
      'ラーメン',
      '가나다',
      'Вася-77',
      'สมชาย',
      'क्षितिज',
      'محمد',
      'น้ำฝน',
      'ကျွေး',
      'DJ Вася',
    ];
    for (const name of names) expect(nameOf(name)).toBe(name);
  });

  it('makes full-width letters plain and spaces single', () => {
    expect(nameOf('  Ａｎｎａ \u00a0\u3000 K ')).toBe('Anna K');
  });

  it('counts characters, and code units only against what a nick on a relay may take', () => {
    expect(problemOf('ab')).toBe('short');
    expect(problemOf('𠀋a')).toBe('short');
    expect(nameOf('𠀋'.repeat(12))).not.toBeNull();
    expect(problemOf('𠀋'.repeat(13))).toBe('long');
    expect(nameOf('明'.repeat(20))).not.toBeNull();
    expect(problemOf('a'.repeat(21))).toBe('long');
    // Refused before it is normalized, which would leave three characters.
    expect(problemOf(`${' '.repeat(200)}Ann`)).toBe('long');
  });

  it('takes two characters when both are Chinese, kana or Korean syllables', () => {
    for (const name of ['小明', '𠀋𠀋', 'リー', 'かな', '민수']) expect(nameOf(name)).toBe(name);
    for (const name of ['明', '小1', '小a', 'Вы', 'ㅇㅇ', '〇']) expect(problemOf(name), name).toBe('short');
  });

  it('refuses characters that draw nothing, stack up or only look like letters', () => {
    const zeroWidth = 'an\u200bna';
    const hangulFiller = 'a\u3164b';
    const direction = 'an\u202ena';
    const stacked = 'an\u0323\u0323\u0323\u0323na';
    const smallCapitals = 'ᴀɴɴᴀ';
    const koreanCircle = 'ㅇlaf';
    const thaiTower = 'ก\u0e49\u0e49\u0e49';
    const names = [
      zeroWidth,
      hangulFiller,
      direction,
      stacked,
      smallCapitals,
      koreanCircle,
      thaiTower,
      'ꓮꓐꓚ',
      '___',
      'a.b',
      // How a relay shows an account's second connection.
      'Ragnar#2',
      'ann🙂',
      '٣٤٥',
    ];
    for (const name of names) expect(problemOf(name)).toBe('characters');
  });

  it('refuses two alphabets within one word', () => {
    const cyrillicA = 'Аnna';
    const greekNu = 'Oliνer';
    expect(problemOf(cyrillicA)).toBe('mixedScripts');
    expect(problemOf(greekNu)).toBe('mixedScripts');
  });
});
