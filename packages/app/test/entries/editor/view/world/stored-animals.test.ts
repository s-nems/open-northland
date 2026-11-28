import { positionOfNode } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { animalsOnStoredNodes } from '../../../../../src/entries/editor/view/world/stored-animals.js';

const BOAR = 30;
const BEAR = 31;
const TRIBES = new Map([
  ['boars', BOAR],
  ['bears', BEAR],
]);
const PUSHED = positionOfNode(40, 40);
const animal = (id: number, tribe: number) => ({
  id,
  components: { Settler: { tribe }, Position: PUSHED },
});

describe('the animals of the editor world', () => {
  it('stands each animal on its record’s node, in the records’ order, and leaves a species whose counts differ', () => {
    const person = { id: 2, components: { Settler: { tribe: 1 }, Person: {}, Position: PUSHED } };
    const entities = [animal(1, BOAR), person, animal(3, BOAR), animal(4, BEAR)];
    const records = [
      { hx: 10, hy: 10, species: 'boars' },
      { hx: 4, hy: 4, species: 'bears' },
      { hx: 12, hy: 14, species: 'boars' },
      { hx: 6, hy: 6, species: 'bears' },
    ];
    const placed = animalsOnStoredNodes(entities, records, (species) => TRIBES.get(species));
    expect(placed.map((entity) => entity.components.Position)).toEqual([
      positionOfNode(10, 10),
      PUSHED,
      positionOfNode(12, 14),
      PUSHED,
    ]);
    expect(placed[1]).toBe(person);
  });
});
