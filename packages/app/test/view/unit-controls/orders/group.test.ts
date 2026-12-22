import type { Entity, PlayerCommand, UnitSelectionCommand } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { enqueueUnitSelection } from '../../../../src/view/unit-controls/orders/group.js';

describe('bounded selection gestures', () => {
  it('keeps different equipment slots and each member’s compound action order in one envelope', () => {
    const commands: UnitSelectionCommand[] = Array.from({ length: 1000 }, (_, i) => [
      { kind: 'unequipGood' as const, entity: (i + 1) as Entity, group: 'misc' as const, slot: i % 3 },
      {
        kind: 'equipGood' as const,
        entity: (i + 1) as Entity,
        group: 'misc' as const,
        slot: i % 3,
        goodType: 70,
      },
    ]).flat();
    const issued: PlayerCommand[] = [];
    expect(enqueueUnitSelection(commands, (command) => issued.push(command))).toBe(true);
    expect(issued).toHaveLength(1);
    expect(issued[0]?.kind).toBe('unitOrdersGroup');
    const group = issued[0];
    if (group?.kind !== 'unitOrdersGroup') throw new Error('expected compound gesture');
    expect(group.members).toHaveLength(1000);
    expect(
      group.members.flatMap(({ entity, actions }) => actions.map((action) => ({ ...action, entity }))),
    ).toEqual(commands);
    expect(new TextEncoder().encode(JSON.stringify(group)).length).toBeLessThan(512 * 1024);
  });

  it('never silently reorders interleaved settlers or truncates a member’s action list', () => {
    const order = (entity: number): UnitSelectionCommand => ({
      kind: 'cancelTraining',
      entity: entity as Entity,
    });
    for (const commands of [
      [order(1), order(2), order(1)],
      [order(1), order(1), order(1)],
    ]) {
      const issued: PlayerCommand[] = [];
      let refused = 0;
      expect(
        enqueueUnitSelection(
          commands,
          (command) => issued.push(command),
          () => refused++,
        ),
      ).toBe(false);
      expect(issued).toEqual([]);
      expect(refused).toBe(1);
    }
  });
});
