// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { choiceList } from '../../src/rule-lines/choice-list.js';

const WORDS = {
  search: 'Szukaj',
  searchLabel: 'Szukaj na liście',
  empty: 'Pusto',
  noMatch: 'Nic',
  shownOf: '{shown} z {count}',
};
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
    const typed = (text: string, isComposing = false) => {
      search.value = text;
      search.dispatchEvent(new Event('input'));
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing }));
    };
    typed('o');
    expect(picked).toEqual([]);
    // An input method's Enter takes its candidate, not the entry.
    typed('zato', true);
    expect(picked).toEqual([]);
    typed('zato');
    expect(picked).toEqual(['Zatoka']);
  });

  it('empties the typed search with the first Esc and leaves the next one to the popover round it', () => {
    const list = choiceList(
      NAMES.map((label) => ({ label, chosen: false, pick: () => {} })),
      WORDS,
      'punkt',
    );
    document.body.replaceChildren(list);
    const search = list.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null) throw new Error('no search');
    search.focus();
    search.value = 'zato';
    search.dispatchEvent(new Event('input'));
    const pressEscape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      search.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(pressEscape()).toBe(true);
    expect([search.value, list.querySelectorAll('.editor-choices__entry').length]).toEqual([
      '',
      NAMES.length,
    ]);
    expect(pressEscape()).toBe(false);
    expect(document.activeElement).toBe(search);
  });
});
