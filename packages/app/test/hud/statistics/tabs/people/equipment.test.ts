import type { EquipCategory } from '@open-northland/data';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import type { SeatPerson } from '../../../../../src/hud/statistics/seat-people.js';
import {
  type GearRow,
  gearRows,
  namedHolders,
} from '../../../../../src/hud/statistics/tabs/people/equipment.js';
import { peopleIndex } from '../../../../../src/hud/statistics/tabs/people/jobs.js';

const content = sandboxContent();
const index = peopleIndex(content);
const idOf = (rows: readonly { readonly typeId: number; readonly id: string }[], id: string): number => {
  const found = rows.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no '${id}'`);
  return found.typeId;
};
const good = (id: string): number => idOf(content.goods, id);
const job = (id: string): number => idOf(content.jobs, id);

let nextId = 1;
const person = (
  kind: SeatPerson['kind'],
  jobType: number | null,
  held: readonly [EquipCategory, string][] = [],
): SeatPerson => ({
  id: nextId++,
  kind,
  jobType,
  monster: false,
  female: false,
  fightPct: null,
  housed: true,
  held: held.map(([slot, id]) => ({ goodType: good(id), slot })),
});

const rowOf = (rows: readonly GearRow[], key: string): GearRow | undefined => rows.find((r) => r.key === key);

describe('gearRows', () => {
  it('counts a slot by its goods and its lacks only among the people it serves', () => {
    const toolHolder = person('worker', job('joiner'), [['tool', 'tool_iron']]);
    const joiner = person('worker', job('joiner'));
    const builder = person('worker', job('builder'));
    const scout = person('worker', job('scout'));
    const soldier = person('soldier', job('soldier_spear'), [['weapon', 'spear_iron']]);
    const woman = person('woman', null);
    const rows = gearRows(content, index, [toolHolder, joiner, builder, scout, soldier, woman], () => false);

    const tools = rowOf(rows, 'tool');
    expect(tools?.holders).toEqual([toolHolder.id]);
    expect(tools?.goods).toEqual([{ goodType: good('tool_iron'), holders: 1 }]);
    // The assistant hands no tool to a scout or a soldier, and a woman wears no gear.
    expect(tools?.lacking).toEqual([joiner.id, builder.id]);
    expect(rowOf(rows, 'boots')?.lacking).toEqual([
      toolHolder.id,
      joiner.id,
      builder.id,
      scout.id,
      soldier.id,
    ]);
    expect(rowOf(rows, 'weapon')?.lacking).toEqual([]);
    expect(rowOf(rows, 'armor')?.lacking).toEqual([soldier.id]);
  });

  it('lists a carried good when held, or lacked while in stock, a stand-in counting as held', () => {
    const drinker = person('worker', job('joiner'), [['misc', 'potion_food_small']]);
    const thirsty = person('worker', job('joiner'));
    const hero = person('hero', null);
    const stock = new Set([good('mead'), good('potion_food_big')]);
    const rows = gearRows(content, index, [drinker, thirsty, hero], (goodType) => stock.has(goodType));

    expect(rowOf(rows, `misc:${good('potion_food_small')}`)?.holders).toEqual([drinker.id]);
    // A big food potion does nothing the small one in the bag does not, and a hero has no hunger.
    expect(rowOf(rows, `misc:${good('potion_food_big')}`)?.lacking).toEqual([thirsty.id]);
    expect(rowOf(rows, `misc:${good('mead')}`)?.lacking).toEqual([drinker.id, thirsty.id]);
    // Nobody holds the strength amulet and the seat has none to hand out.
    expect(rowOf(rows, `misc:${good('amulet_strength')}`)).toBeUndefined();
  });
});

describe('namedHolders', () => {
  it('names the two largest trades and sums the rest, unless one more would only replace the sum', () => {
    const trades = [
      { key: 1, count: 9 },
      { key: 2, count: 3 },
      { key: 3, count: 2 },
      { key: 4, count: 1 },
    ];
    expect(namedHolders(trades)).toEqual({ named: trades.slice(0, 2), others: 3 });
    expect(namedHolders(trades.slice(0, 3))).toEqual({ named: trades.slice(0, 3), others: 0 });
  });
});
