import { checkAccountName } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { accountNameKey, isReservedKey } from '../../src/auth/name-key.js';

describe('accountNameKey', () => {
  it('is one key for names that look alike', () => {
    const alike = [
      ['Snems', 'SNEMS', 'S_n-e ms', 'Śnęms', 'Snerns'],
      ['Olivia', 'OIivia', '0l1via', 'OLIVIA'],
      ['cop', 'сор', 'СОР'],
      ['Łukasz', 'lukasz', 'Iukasz'],
      ['Strauß', 'STRAUSS', 'Strauẞ'],
      ['Νίκος', 'ΝΙΚΟΣ', 'νικοσ'],
      ['ニロ力', '二口カ'],
    ];
    for (const names of alike) expect(new Set(names.map(accountNameKey)).size, names.join(' ')).toBe(1);
  });

  it('tells names apart that people can tell apart', () => {
    const names = [
      'Anna',
      'Anna2',
      'Hanna',
      'Вася',
      'Ваня',
      'かき',
      'がき',
      '가나다',
      '小明',
      'สมชาย',
      'สมชัย',
    ];
    expect(new Set(names.map(accountNameKey)).size).toBe(names.length);
  });

  it('turns every Latin letter a name may hold into plain letters', () => {
    const foreign: string[] = [];
    for (let code = 0; code <= 0x1eff; code++) {
      const checked = checkAccountName(`zz${String.fromCodePoint(code)}`);
      if (!checked.ok || !/\p{Script=Latin}/u.test(String.fromCodePoint(code))) continue;
      if (!/^[a-z]+$/.test(accountNameKey(checked.name))) foreign.push(checked.name);
    }
    expect(foreign).toEqual([]);
  });

  it('reserves the names of the game and its staff in every spelling', () => {
    const reserved = [
      'Admin',
      'АДМИН',
      'Adm1n',
      'Open_Northland',
      'openNorthIand 2',
      'The Moderator',
      '系统',
    ];
    for (const name of reserved) expect(isReservedKey(accountNameKey(name)), name).toBe(true);
    for (const name of ['Badminton', 'Botanik', 'Modest']) {
      expect(isReservedKey(accountNameKey(name)), name).toBe(false);
    }
  });
});
