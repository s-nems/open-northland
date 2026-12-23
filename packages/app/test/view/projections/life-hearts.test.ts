import { fx } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { type Ent, snapshotOf } from '../../../../world/test/support/snapshot.js';
import { computeLifeHearts } from '../../../src/view/projections/life-hearts.js';

const LIVESTOCK_TRIBE = 19;
const PEOPLE_TRIBE = 1;
const PLAYER = 0;
const ENEMY = 1;

type Pool = { hitpoints: number; max: number };

const unit = (id: number, tribe: number, player: number, health?: Pool): Ent => ({
  id,
  components: {
    Settler: { tribe },
    Owner: { player },
    Position: { x: fx.fromInt(1), y: fx.fromInt(1) },
    ...(health !== undefined ? { Health: health } : {}),
  },
});

const animal = (id: number, health?: Pool): Ent => unit(id, LIVESTOCK_TRIBE, PLAYER, health);
const person = (id: number, health?: Pool, player = PLAYER): Ent => {
  const body = unit(id, PEOPLE_TRIBE, player, health);
  return { id, components: { ...body.components, Person: { person: true } } };
};

const heartsOf = (entities: Ent[], selected?: ReadonlySet<number>) =>
  computeLifeHearts(snapshotOf(entities), {
    isLivestockTribe: (tribe) => tribe === LIVESTOCK_TRIBE,
    selected,
    viewer: PLAYER,
  });

const hearts = (...entities: Ent[]) => heartsOf(entities);

describe('computeLifeHearts - who among the people wears one', () => {
  it('a person wears none, however wounded, until his own player selects him', () => {
    const hurt = person(1, { hitpoints: 10, max: 100 });
    expect(hearts(hurt)).toHaveLength(0);
    expect(heartsOf([hurt], new Set([1]))[0]?.life).toBe(0.1);
  });

  it('a selected enemy wears none, but a whole-map spectator sees any selected person', () => {
    const theirs = person(1, { hitpoints: 50, max: 100 }, ENEMY);
    expect(heartsOf([theirs], new Set([1]))).toHaveLength(0);
    const ours = person(2, { hitpoints: 50, max: 100 });
    const watched = computeLifeHearts(snapshotOf([theirs, ours]), {
      isLivestockTribe: () => false,
      selected: new Set([1, 2]),
      viewer: null,
    });
    expect(watched.map((heart) => heart.id)).toEqual([1, 2]);
  });
});

describe('computeLifeHearts - only the units under the screen', () => {
  it('reads the stock and selected standing in the box and none beyond it, still by ascending id', () => {
    const at = (e: Ent, tileX: number): Ent => ({
      id: e.id,
      components: { ...e.components, Position: { x: fx.fromInt(tileX), y: fx.fromInt(1) } },
    });
    const box = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    const far = at(person(1, { hitpoints: 50, max: 100 }), 200);
    const near = at(person(2, { hitpoints: 50, max: 100 }), 5);
    const stock = at(animal(3), 2);
    const inputs = {
      isLivestockTribe: (tribe: number) => tribe === LIVESTOCK_TRIBE,
      selected: new Set([1, 2]),
      viewer: PLAYER,
    };
    const world = snapshotOf([far, near, stock]);
    expect(computeLifeHearts(world, inputs, box).map((heart) => heart.id)).toEqual([2, 3]);
    expect(computeLifeHearts(world, inputs).map((heart) => heart.id)).toEqual([1, 2, 3]);
  });
});
