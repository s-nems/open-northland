import type { LandscapeGroup, LandscapeKind } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import {
  type LandscapeEntry,
  searchCatalogue,
} from '../../../../../src/editor/stages/objects/catalogue/entries.js';
import { groupEntries } from '../../../../../src/editor/stages/objects/catalogue/groups.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

/** The full-grown state of the fixture's beeches and the most bread a pile holds. */
const GROWN = 3;
const FULL_PILE = 4;

const kind = (name: string, category: LandscapeKind['category'], highest: number): LandscapeKind => ({
  name,
  category,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  grows: category === 'plants',
  chest: false,
  highest,
  states: highest,
});
const entry = (of: LandscapeKind, label: string): LandscapeEntry => ({
  thing: 'landscape',
  kind: of,
  label,
  gameName: null,
  level: { kind: 'growth' },
  group: null,
  wall: null,
  rarelyPlaced: false,
  size: null,
  bodyCells: 1,
  alike: null,
  drawnAs: null,
  search: { name: [], graphic: [], category: [] },
});
const BEECH = kind('beech 01', 'plants', GROWN);
const OTHER_BEECH = kind('beech 02', 'plants', GROWN);
const BREAD = kind('bread', 'goods', FULL_PILE);
const UNLISTED = kind('beech 03', 'plants', GROWN);
const BY_NAME = new Map(
  [entry(BEECH, 'Buk 1'), entry(OTHER_BEECH, 'Buk 2'), entry(BREAD, 'Chleb')].map((each) => [
    each.kind.name,
    each,
  ]),
);
const GROUPS: readonly LandscapeGroup[] = [
  {
    name: 'Bread',
    category: 'goods',
    items: [
      { kind: BREAD, level: FULL_PILE, weight: 1 },
      { kind: BREAD, level: 2, weight: 3 },
    ],
  },
  {
    name: 'Beeches',
    category: 'plants',
    items: [
      { kind: BEECH, level: 1, weight: 1 },
      { kind: OTHER_BEECH, level: GROWN, weight: 2 },
    ],
  },
  {
    name: 'Mixed beeches',
    category: 'plants',
    items: [
      { kind: BEECH, level: 1, weight: 1 },
      { kind: UNLISTED, level: 1, weight: 1 },
    ],
  },
  {
    name: 'Old beeches',
    category: 'plants',
    items: [
      { kind: BEECH, level: GROWN, weight: 1 },
      { kind: OTHER_BEECH, level: GROWN, weight: 1 },
    ],
  },
];

describe('groupEntries', () => {
  it('names a group of one graphic as that graphic and of several by its name, the original’s where none is translated', async () => {
    const words = await loadEditorMessages('pol');
    const entries = groupEntries(GROUPS, BY_NAME, words.objects);
    // The group of a graphic the catalogue does not list is left out.
    expect(entries.map(({ label, face, covers }) => [label, face.label, [...covers]])).toEqual([
      ['Chleb', 'Chleb', ['bread']],
      ['Buki', 'Buk 2', ['beech 01', 'beech 02']],
      ['Old beeches', 'Buk 1', ['beech 01', 'beech 02']],
    ]);
    expect(entries.map(({ tip }) => tip).slice(0, 2)).toEqual([
      'Każde postawienie losuje poziom: 2, 4.',
      'Każde postawienie losuje jedno z: Buk 1, Buk 2.',
    ]);
  });

  it('is found by the original’s name and the labels of its graphics', async () => {
    const words = await loadEditorMessages('pol');
    const entries = groupEntries(GROUPS, BY_NAME, words.objects);
    const found = (query: string) => searchCatalogue(entries, query).byName.map(({ label }) => label);
    expect([found('beeches'), found('buk 2')]).toEqual([
      ['Buki', 'Old beeches'],
      ['Buki', 'Old beeches'],
    ]);
  });
});
