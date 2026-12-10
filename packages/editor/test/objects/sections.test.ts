import { describe, expect, it } from 'vitest';
import {
  departmentOf,
  familyOf,
  filterTakes,
  OBJECT_SECTIONS,
  OBJECT_TREE,
  SECTION_PARTS,
  type SectionPart,
} from '../../src/objects/index.js';
import { type GraphicFacts, partOf, sectionOf } from '../../src/objects/sections.js';

/** A still decoration of `editGroups` with no logic row, which only the edit groups and family file. */
const facts = (editGroups: readonly string[], more: Partial<GraphicFacts> = {}): GraphicFacts => ({
  editGroups,
  family: '',
  logicKind: '',
  moves: false,
  good: false,
  ownable: false,
  hidden: false,
  gathered: false,
  ...more,
});

describe('the tree of the catalogue', () => {
  it('holds every section in exactly one department, and a filter takes a section by it or by its department', () => {
    const listed = OBJECT_TREE.flatMap(({ sections }) => sections);
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).toEqual(OBJECT_SECTIONS);
    for (const { department, sections } of OBJECT_TREE)
      for (const section of sections) {
        expect(departmentOf(section)).toBe(department);
        expect([
          filterTakes(department, section),
          filterTakes(section, section),
          filterTakes('all', section),
        ]).toEqual([true, true, true]);
        expect(OBJECT_SECTIONS.filter((other) => filterTakes(section, other))).toEqual([section]);
      }
  });

  it('files each graphic in one section of the tree, and in a part only where the section has parts', () => {
    const graphics: readonly GraphicFacts[] = [
      facts([], { logicKind: 'tree' }),
      facts([], { logicKind: 'rock' }),
      facts(['stones khaki small']),
      facts([], { logicKind: 'gold_mine' }),
      facts(['good piles all'], { good: true }),
      facts(['chests']),
      facts(['ruins_frank']),
      facts(['misc_dungeon']),
      facts(['effects'], { moves: true }),
      facts(['effects']),
      facts([], { ownable: true }),
      facts([], { gathered: true }),
      facts(['misc_signs'], { hidden: true }),
      facts(['nothing anyone files']),
    ];
    const filed = graphics.map((graphic) => {
      const section = sectionOf(graphic);
      return { section, part: partOf(section, graphic) };
    });
    expect(filed.map(({ section, part }) => [section, part])).toEqual([
      ['plants', 'trees'],
      ['rocks', 'stone'],
      ['rocks', 'stoneless'],
      ['deposits', null],
      ['goods', null],
      ['chests', null],
      ['ruins', null],
      ['dungeons', null],
      ['effects', null],
      ['ornaments', null],
      ['walls', null],
      ['gathered', null],
      ['markers', null],
      ['ornaments', null],
    ]);
    for (const { section, part } of filed) {
      const parts: readonly (SectionPart | null)[] = SECTION_PARTS[section] ?? [null];
      expect(parts).toContain(part);
    }
  });

  it('gives a themed edit group a department of its own, whatever else its graphics are', () => {
    const figure = facts(['xmas figures'], { logicKind: 'tree', moves: true, hidden: true });
    const ornament = facts(['xmas ornaments', 'misc_dungeon']);
    expect([sectionOf(figure), sectionOf(ornament)]).toEqual(['christmasFigures', 'christmasOrnaments']);
    expect(new Set([departmentOf(sectionOf(figure)), departmentOf(sectionOf(ornament))])).toEqual(
      new Set(['christmas']),
    );
    expect(OBJECT_TREE.find(({ department }) => department === 'christmas')?.sections).toEqual([
      'christmasFigures',
      'christmasOrnaments',
    ]);
  });

  it('files a graphic by its family before its edit group, which sorts it out of a mixed group', () => {
    expect(sectionOf(facts(['ruins_saracen'], { family: 'broken hull' }))).toBe('wrecks');
    expect(sectionOf(facts(['misc'], { family: 'tent' }))).toBe('houses');
  });
});

describe('the family of a graphic', () => {
  it('takes a family as the name without the numbers that end its words', () => {
    expect(['beech 01', 'basic_wall_h_01', 'norne fat00', 'wonder 8th blue'].map(familyOf)).toEqual([
      'beech',
      'basic wall h',
      'norne fat',
      'wonder 8th blue',
    ]);
  });
});
