// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { choiceList } from '../../../../../../src/entries/editor/stages/rules/slots/choice-list.js';

const WORDS = { search: 'Szukaj', searchLabel: 'Szukaj na liście', empty: 'Pusto', noMatch: 'Nic' };
const NAMES = [
  'Plaża',
  'Dolina',
  'Zatoka',
  'Kopalnia',
  'Pole bitwy',
  'Brzeg',
  'Stary dąb',
  'Wioska',
  'Fiord',
];

describe('a slot list with a search', () => {
  it('picks with Enter the one entry the search leaves, and nothing while more are left', () => {
    const picked: string[] = [];
    const list = choiceList(
      NAMES.map((label) => ({ label, chosen: false, pick: () => picked.push(label) })),
      WORDS,
      'punkt',
    );
    document.body.replaceChildren(list);
    const search = list.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null) throw new Error('no search');
    const typed = (text: string) => {
      search.value = text;
      search.dispatchEvent(new Event('input'));
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    };
    typed('o');
    expect(picked).toEqual([]);
    typed('zato');
    expect(picked).toEqual(['Zatoka']);
  });
});
