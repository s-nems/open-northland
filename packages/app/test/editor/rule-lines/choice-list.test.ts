// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { choiceList } from '../../../src/editor/rule-lines/choice-list.js';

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

  it('steps down from the search onto the entry the slot holds', () => {
    const list = choiceList(
      NAMES.map((label) => ({ label, chosen: label === 'Brzeg', pick: () => {} })),
      WORDS,
      'punkt',
    );
    document.body.replaceChildren(list);
    const search = list.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null) throw new Error('no search');
    search.focus();
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement?.textContent).toBe('Brzeg');
    // Down again walks on from there.
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement?.textContent).toBe('Stary dąb');
  });
});

describe('a slot list with tens of thousands of entries', () => {
  it('draws the first two hundred and the chosen one, says how many it holds, and narrows on search', () => {
    const many = Array.from({ length: 60000 }, (_, n) => ({
      label: `Obszar ${n + 1}`,
      chosen: n === 59999,
      pick: () => {},
    }));
    const list = choiceList(many, WORDS, 'obszar');
    document.body.replaceChildren(list);
    const drawn = () => [...list.querySelectorAll('.editor-choices__entry')].map((row) => row.textContent);
    expect(drawn()).toHaveLength(201);
    expect(drawn().at(-1)).toBe('Obszar 60000');
    expect(list.querySelector('.editor-note')?.textContent).toBe('201 z 60000');
    const search = list.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null) throw new Error('no search');
    search.value = 'obszar 5999';
    search.dispatchEvent(new Event('input'));
    expect(drawn()).toHaveLength(16);
    expect(drawn().slice(0, 2)).toEqual(['Obszar 5999', 'Obszar 15999']);
    expect(list.querySelector<HTMLElement>('.editor-note')?.hidden).toBe(true);
  });
});

describe('a slot list in sections', () => {
  it('draws each section whole up to the cap, so a short section after long ones needs no search', () => {
    const SECTION = 150;
    const section = (name: string, count: number) =>
      Array.from({ length: count }, (_, n) => ({
        label: `${name} ${n + 1}`,
        section: name,
        chosen: false,
        pick: () => {},
      }));
    const list = choiceList(
      [...section('Wikingowie', SECTION), ...section('Frankowie', SECTION), ...section('Potwory', 3)],
      WORDS,
      'figura',
    );
    document.body.replaceChildren(list);
    const drawn = [...list.querySelectorAll('.editor-choices__entry')].map((row) => row.textContent);
    expect(drawn).toHaveLength(2 * SECTION + 3);
    expect(drawn.at(-1)).toBe('Potwory 3');
    expect(list.querySelector<HTMLElement>('.editor-note')?.hidden).toBe(true);
  });
});
