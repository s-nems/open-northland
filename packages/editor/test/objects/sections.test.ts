import { describe, expect, it } from 'vitest';
import { SECTION_PARTS, type SectionPart } from '../../src/objects/index.js';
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
});
