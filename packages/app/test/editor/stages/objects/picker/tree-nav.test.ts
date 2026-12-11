// @vitest-environment jsdom
import type { ObjectFilter, ObjectSection } from '@open-northland/editor/objects';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTreeNav, treeEntries } from '../../../../../src/editor/stages/objects/picker/tree-nav.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const WORDS = (await loadEditorMessages('pol')).objects;
const OWN = { label: 'Co stawiasz', all: 'Wszystko', allTip: 'Cały katalog' };
/** A catalogue of plants, fish and goods: „Przyroda” of two sections, „Zasoby” of one, no other. */
const PRESENT: ReadonlySet<ObjectSection> = new Set(['plants', 'fish', 'goods']);

beforeEach(() => {
  // jsdom lays nothing out, so the rows of chips are never measured.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function opened() {
  const chosen: ObjectFilter[] = [];
  const lifetime = new AbortController();
  const nav = createTreeNav(WORDS, OWN, PRESENT, (filter) => chosen.push(filter), lifetime.signal);
  document.body.append(nav.element);
  const shown = (row: string) =>
    [...nav.element.querySelectorAll<HTMLButtonElement>(`.editor-objects__${row} > button`)]
      .filter((chip) => chip.closest('[hidden]') === null)
      .map((chip) => [chip.textContent, chip.getAttribute('aria-pressed')]);
  const chip = (label: string) =>
    [...nav.element.querySelectorAll<HTMLButtonElement>('button')].find((one) => one.textContent === label);
  return { nav, chosen, shown, chip };
}

describe('the navigation of the catalogue’s tree', () => {
  it('shows the departments the catalogue holds, and under the chosen one its sections where it has several', () => {
    const { nav, chosen, shown, chip } = opened();
    nav.show('fish');
    expect([shown('departments'), shown('sections')]).toEqual([
      [
        ['Wszystko', 'false'],
        ['Przyroda', 'true'],
        ['Zasoby', 'false'],
      ],
      [
        ['Rośliny', 'false'],
        ['Ławice ryb', 'true'],
      ],
    ]);
    // The sections are plain words under the departments' chips, not a second row of the same buttons.
    const section = chip('Rośliny');
    expect([
      section?.classList.contains('on-button'),
      chip('Przyroda')?.classList.contains('on-button'),
    ]).toEqual([false, true]);
    // A department of one section shows no row of sections.
    nav.show('supplies');
    expect(shown('sections')).toEqual([]);
    chip('Przyroda')?.click();
    nav.show('nature');
    chip('Rośliny')?.click();
    expect(chosen).toEqual(['nature', 'plants']);
  });

  it('fades the departments and sections without a hit under a search', () => {
    const { nav, chip } = opened();
    nav.show('nature', new Set(['fish']));
    const faded = ['Przyroda', 'Zasoby', 'Rośliny', 'Ławice ryb'].map((label) =>
      chip(label)?.hasAttribute('data-empty'),
    );
    expect(faded).toEqual([false, true, true, false]);
  });

  it('is one tab stop over both rows', () => {
    const { nav } = opened();
    nav.show('plants');
    const stops = [...nav.element.querySelectorAll<HTMLButtonElement>('button')].map((chip) => chip.tabIndex);
    expect(stops).toEqual([0, -1, -1, -1, -1]);
  });

  it('gives a dropdown the same tree in the same words: everything, then each department whole and its sections', () => {
    expect(treeEntries(WORDS, { all: 'Wszystko', whole: WORDS.tree.whole }, PRESENT)).toEqual([
      { id: 'all', label: 'Wszystko' },
      {
        group: 'Przyroda',
        choices: [
          { id: 'nature', label: 'Cały dział', short: 'Przyroda' },
          { id: 'plants', label: 'Rośliny' },
          { id: 'fish', label: 'Ławice ryb' },
        ],
      },
      {
        group: 'Zasoby',
        choices: [
          { id: 'supplies', label: 'Cały dział', short: 'Zasoby' },
          { id: 'goods', label: 'Towary' },
        ],
      },
    ]);
  });
});
