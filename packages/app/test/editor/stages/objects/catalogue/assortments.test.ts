import type { Assortment, LandscapeKind, SectionPart } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { assortmentEntries } from '../../../../../src/editor/stages/objects/catalogue/assortments.js';
import {
  type LandscapeEntry,
  searchCatalogue,
} from '../../../../../src/editor/stages/objects/catalogue/entries.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

/** The full-grown state of the fixture's trees. */
const GROWN = 3;

const kind = (name: string, part: SectionPart): LandscapeKind => ({
  name,
  section: 'plants',
  part,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  grows: part === 'trees',
  chest: false,
  highest: part === 'trees' ? GROWN : 1,
  states: GROWN,
});
const entry = (of: LandscapeKind, label: string): LandscapeEntry => ({
  thing: 'landscape',
  kind: of,
  label,
  gameName: null,
  level: { kind: of.grows ? 'growth' : 'fixed' },
  wall: null,
  size: null,
  bodyCells: 1,
  alike: null,
  drawnAs: null,
  search: { name: [], graphic: [], place: [] },
});
const BEECH = kind('beech 01', 'trees');
const FIR = kind('fir 01', 'trees');
const PINE = kind('pine 01', 'trees');
const GRASS = kind('grass 01', 'meadow');
const BY_NAME = new Map(
  [entry(BEECH, 'Buk'), entry(FIR, 'Jodła'), entry(PINE, 'Sosna'), entry(GRASS, 'Trawa')].map((each) => [
    each.kind.name,
    each,
  ]),
);
/** A pack set of a part for each of `graphics`, each a family of its own, in the part of trees. */
const packSet = (name: string, graphics: readonly string[]): Assortment => ({
  source: 'pack',
  name,
  section: 'plants',
  part: 'trees',
  sowing: {
    sows: 'landscape',
    section: 'plants',
    parts: graphics.map((graphic) => ({ weight: 1, kinds: { meadow: [graphic] } })),
    share: 0.2,
    clumping: 0.7,
    steepest: 40,
  },
  breadth: graphics.length,
});
const SETS: readonly Assortment[] = [
  packSet('Beeches', ['beech 01']),
  packSet('Group - forest Fir + Pine', ['fir 01', 'pine 01', 'grass 01']),
  packSet('Group - forest Mix', ['fir 01', 'pine 01', 'beech 01', 'grass 01']),
  packSet('Unnamed', ['fir 01', 'beech 01']),
  // A set of a graphic the catalogue does not list.
  packSet('Mixed beeches', ['beech 01', 'beech 09']),
];

describe('assortmentEntries', () => {
  it('names a pack set in the author’s words, the broadest of a part first, without one the catalogue lacks', async () => {
    const words = await loadEditorMessages('pol');
    const entries = assortmentEntries(SETS, BY_NAME, words.objects, (species) => species, 'pl');
    expect(entries.map(({ label, parts }) => [label, parts])).toEqual([
      ['Las mieszany', ['Jodła', 'Sosna', 'Buk', 'Trawa']],
      ['Las jodłowo-sosnowy', ['Jodła', 'Sosna', 'Trawa']],
      ['Unnamed', ['Jodła', 'Buk']],
      ['Buki', ['Buk']],
    ]);
    expect(entries[0]?.tip).toBe('Każde postawienie losuje jedno z: Jodła, Sosna, Buk, Trawa.');
    expect(entries.map(({ grows }) => grows)).toEqual([true, true, true, true]);
  });

  it('is found by its name, the list’s, everyday words, the labels of its parts and the words of its place', async () => {
    const words = await loadEditorMessages('pol');
    const entries = assortmentEntries(SETS, BY_NAME, words.objects, (species) => species, 'pl');
    const found = (query: string) => searchCatalogue(entries, query).byName.map(({ label }) => label);
    expect(found('las')).toEqual(['Las mieszany', 'Las jodłowo-sosnowy']);
    expect(found('forest mix')).toEqual(['Las mieszany']);
    expect(found('sosna')).toEqual(['Las mieszany', 'Las jodłowo-sosnowy']);
    // An everyday word the names lack: a conifer wood is a „bór”, and any wood too.
    expect(found('bór')).toEqual(['Las mieszany', 'Las jodłowo-sosnowy']);
    expect(searchCatalogue(entries, 'zestawy').byPlace).toHaveLength(entries.length);
  });
});
