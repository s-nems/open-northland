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
/** The water lily's states: in flower, then leaves alone. */
const LILY_FLOWERS = [1, 2] as const;
const LILY_LEAVES = [3, 4] as const;

const kind = (name: string, section: LandscapeKind['section'], highest: number): LandscapeKind => ({
  name,
  section,
  part: section === 'plants' ? 'trees' : null,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  grows: section === 'plants',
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
  wall: null,
  size: null,
  bodyCells: 1,
  alike: null,
  drawnAs: null,
  search: { name: [], graphic: [], place: [] },
});
const BEECH = kind('beech 01', 'plants', GROWN);
const OTHER_BEECH = kind('beech 02', 'plants', GROWN);
const BREAD = kind('bread', 'goods', FULL_PILE);
const UNLISTED = kind('beech 03', 'plants', GROWN);
const WATER_LILY = kind('waterlily 01', 'plants', LILY_LEAVES.length + LILY_FLOWERS.length);
const BY_NAME = new Map(
  [
    entry(BEECH, 'Buk 1'),
    entry(OTHER_BEECH, 'Buk 2'),
    entry(BREAD, 'Chleb'),
    entry(WATER_LILY, 'Lilia wodna'),
  ].map((each) => [each.kind.name, each]),
);
const GROUPS: readonly LandscapeGroup[] = [
  {
    name: 'Bread',
    section: 'goods',
    part: null,
    items: [
      { kind: BREAD, level: FULL_PILE, weight: 1 },
      { kind: BREAD, level: 2, weight: 3 },
    ],
  },
  {
    name: 'Beeches',
    section: 'plants',
    part: 'trees',
    items: [
      { kind: BEECH, level: 1, weight: 1 },
      { kind: OTHER_BEECH, level: GROWN, weight: 2 },
    ],
  },
  {
    name: 'Mixed beeches',
    section: 'plants',
    part: 'trees',
    items: [
      { kind: BEECH, level: 1, weight: 1 },
      { kind: UNLISTED, level: 1, weight: 1 },
    ],
  },
  {
    name: 'Old beeches',
    section: 'plants',
    part: 'trees',
    items: [
      { kind: BEECH, level: GROWN, weight: 1 },
      { kind: OTHER_BEECH, level: GROWN, weight: 1 },
    ],
  },
  {
    name: 'Water lilies',
    section: 'plants',
    part: 'meadow',
    items: [...LILY_FLOWERS, ...LILY_LEAVES].map((level) => ({ kind: WATER_LILY, level, weight: 1 })),
  },
  {
    name: 'lily leaves',
    section: 'plants',
    part: 'meadow',
    items: LILY_LEAVES.map((level) => ({ kind: WATER_LILY, level, weight: 1 })),
  },
];

describe('groupEntries', () => {
  it('names a group in the author’s words where they name it, else one of one graphic as that graphic and one of several by the list’s name', async () => {
    const words = await loadEditorMessages('pol');
    const entries = groupEntries(GROUPS, BY_NAME, words.objects);
    // The group of a graphic the catalogue does not list is left out.
    expect(entries.map(({ label, face, covers }) => [label, face.label, [...covers]])).toEqual([
      ['Chleb', 'Chleb', ['bread']],
      ['Buki', 'Buk 2', ['beech 01', 'beech 02']],
      ['Old beeches', 'Buk 1', ['beech 01', 'beech 02']],
      ['Lilia wodna', 'Lilia wodna', ['waterlily 01']],
      ['Liście lilii wodnej', 'Lilia wodna', ['waterlily 01']],
    ]);
    expect(entries.map(({ tip }) => tip).slice(0, 2)).toEqual([
      'Każde postawienie losuje poziom: 2, 4.',
      'Każde postawienie losuje jedno z: Buk 1, Buk 2.',
    ]);
  });

  it('stands only for the graphics of its own section, so one of another stays listed in that one', async () => {
    const words = await loadEditorMessages('pol');
    const ripples = kind('wave swamp 01', 'effects', 1);
    const [swamp] = groupEntries(
      [
        {
          name: 'Swamp',
          section: 'plants',
          part: 'trees',
          items: [
            { kind: BEECH, level: GROWN, weight: 1 },
            { kind: ripples, level: 1, weight: 1 },
          ],
        },
      ],
      new Map([...BY_NAME, [ripples.name, entry(ripples, 'Zmarszczki na bagnie')]]),
      words.objects,
    );
    expect([...(swamp?.covers ?? [])]).toEqual(['beech 01']);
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
