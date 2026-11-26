import { describe, expect, it } from 'vitest';
import {
  addHero,
  addHeroGood,
  blankHeroes,
  deleteHero,
  deleteHeroGood,
  type Heroes,
  setHeroCell,
  setHeroName,
  switchHeroes,
} from '../../../src/rules/modules/heroes.js';
import { openedFixture } from '../../fixtures/map.js';
import { modulesScript } from '../../fixtures/modules.js';
import { rulesScript } from '../../fixtures/rules.js';
import { SIEGE_CELLS } from '../../fixtures/siege.js';
import { canonicalScript } from '../../support/canonical-script.js';

const heroesOf = (edit: { readonly script: ReturnType<typeof modulesScript> }): Heroes => {
  const heroes = edit.script.modules.heroes;
  if (heroes === undefined) throw new Error('no heroes');
  return heroes;
};
const strings = () => openedFixture().map.main.strings;

describe('heroes', () => {
  it("places a new hero of the first seat and its tribe in the middle of the map, with a hero's look", () => {
    const script = { ...rulesScript(), modules: {} };
    const heroes = blankHeroes(script, SIEGE_CELLS);
    expect(heroes?.placed).toEqual([
      {
        seat: 0,
        job: 'soldier_sword_long',
        tribe: 'viking',
        x: 3,
        y: 2,
        hitpoints: 30_000,
        equipment: [],
        hero: true,
      },
    ]);
    const on = switchHeroes(script, heroes ?? null).script;
    expect(canonicalScript(on)).toStrictEqual(on);
    expect(blankHeroes({ ...script, seats: [] }, SIEGE_CELLS)).toBeNull();
  });

  it('repeats the last hero without his name, and keeps the last one', () => {
    const script = modulesScript();
    const added = addHero(script);
    const [first, second] = heroesOf(added).placed;
    const { name: _, ...unnamed } = first ?? { name: undefined };
    expect(second).toEqual(unnamed);
    expect(added.step).toEqual({ key: 'rules.addons.heroes.steps.addHero', params: { n: 2 } });
    expect(deleteHero(script, 0).refused).toBe('last');
    expect(heroesOf(deleteHero(added.script, 0)).placed).toEqual([second]);
  });

  it('stores no size for a full size, refuses a seat the map lacks and records no step for a value held', () => {
    const script = modulesScript();
    const full = setHeroCell(script, { row: 0, column: 'scalePct', value: 100 });
    expect(heroesOf(full).placed[0]?.scalePct).toBeUndefined();
    expect(canonicalScript(full.script)).toStrictEqual(full.script);
    expect(setHeroCell(script, { row: 0, column: 'hitpoints', value: 30_000 }).script).toBe(script);
    expect(() => setHeroCell(script, { row: 0, column: 'seat', value: 9 })).toThrow(RangeError);
    expect(() => setHeroCell(script, { row: 0, column: 'scalePct', value: 201 })).toThrow(RangeError);
    const moved = setHeroCell(script, { row: 0, column: 'point', value: { x: 1, y: 3 } });
    expect(heroesOf(moved).placed[0]).toMatchObject({ x: 1, y: 3 });
  });

  it('carries a good once and lets one go', () => {
    const script = modulesScript();
    expect(heroesOf(addHeroGood(script, 0, 'shoes')).placed[0]?.equipment).toEqual([
      'sword_long',
      'armor_plate',
      'shoes',
    ]);
    expect(addHeroGood(script, 0, 'sword_long').script).toBe(script);
    expect(heroesOf(deleteHeroGood(script, 0, 0)).placed[0]?.equipment).toEqual(['armor_plate']);
  });

  it('writes his name into the text he names, and an emptied name leaves him unnamed', () => {
    const script = modulesScript();
    const renamed = setHeroName(script, strings(), 0, 'eng', 'Bjarni');
    expect(renamed.script).toBe(script);
    expect(renamed.records.get('t1')?.after).toEqual({ pol: 'Witaj', eng: 'Bjarni' });
    const emptied = setHeroName(script, strings(), 0, 'pol', '  ');
    expect(heroesOf(emptied).placed[0]?.name).toBeUndefined();
    expect(emptied.records.size).toBe(0);
    const named = setHeroName(emptied.script, strings(), 0, 'pol', 'Ragnar');
    expect(heroesOf(named).placed[0]?.name).toBe('t2');
  });

  it('refuses a new name once the map has no text id left, the hero as he was', () => {
    const script = modulesScript();
    const unnamed = setHeroName(script, strings(), 0, 'pol', ' ');
    const texts = { ...strings(), texts: { ...strings().texts, t999999999: { pol: 'Ostatni' } } };
    const refused = setHeroName(unnamed.script, texts, 0, 'pol', 'Ragnar');
    expect(refused).toMatchObject({ refused: 'noFreeId', script: unnamed.script });
    expect(refused.records.size).toBe(0);
  });
});
