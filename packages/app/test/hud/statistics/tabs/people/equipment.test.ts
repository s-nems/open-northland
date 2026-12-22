import type { EquipCategory } from '@open-northland/data';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { describe, expect, it } from 'vitest';
import type { SeatPerson } from '../../../../../src/hud/statistics/seat-people.js';
import { type GearRow, gearRows } from '../../../../../src/hud/statistics/tabs/people/equipment.js';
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
});
