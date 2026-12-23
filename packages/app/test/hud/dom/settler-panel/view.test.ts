import { describe, expect, it } from 'vitest';
import type { EquipRow, SettlerPanelModel } from '../../../../src/hud/details-panel/model/index.js';
import { PRODUCTION_UNLIMITED } from '../../../../src/hud/details-panel/model/index.js';
import { equipmentSockets } from '../../../../src/hud/dom/settler-panel/equipment.js';
import { settlerHead } from '../../../../src/hud/dom/settler-panel/head.js';
import { NO_PEERS, tradePeers } from '../../../../src/hud/dom/settler-panel/peers.js';
import { toggledProductionCount } from '../../../../src/hud/dom/settler-panel/production.js';
import { seatButton } from '../../../../src/hud/dom/settler-panel/work.js';
import type { ResidentRow } from '../../../../src/hud/tool-panel/residents/rows.js';

const SMITH = 13;
const BAKER = 20;

function resident(id: number, jobType: number | null): ResidentRow {
  return {
    id,
    name: `#${id}`,
    kind: 'worker',
    female: false,
    jobType,
    profession: '',
    trade: '',
    ageYears: null,
    workplace: '',
    products: null,
    weapon: null,
    armor: null,
    posted: false,
    lacks: [],
  };
}

const ROWS = [resident(9, SMITH), resident(3, BAKER), resident(5, SMITH), resident(7, SMITH)];

describe('trade browsing', () => {
  it('lists the seat’s people of the trade in id order and places the selected one', () => {
    expect(tradePeers(ROWS, SMITH, 7)).toEqual({ ids: [5, 7, 9], index: 1 });
    expect(tradePeers(ROWS, SMITH, 3).index).toBe(-1);
  });
});

function row(group: EquipRow['group'], slots: EquipRow['slots'], wearable = true): EquipRow {
  return { slotLabel: group, group, slots, wearable };
}
const EMPTY = { occupied: false, conditionPct: null } as const;

describe('equipment sockets', () => {
  it('gives a hero the arms it carries, locked and not removable, and an open bag', () => {
    const arms = { occupied: true, goodId: 'sword', label: 'Sword', conditionPct: null } as const;
    const potion = {
      occupied: true,
      goodId: 'potion_heal_small',
      label: 'Potion',
      conditionPct: 50,
    } as const;
    const sockets = equipmentSockets(
      [
        row('weapon', [arms], false),
        row('armor', [EMPTY], false),
        row('boots', [EMPTY], false),
        row('misc', [EMPTY, potion]),
      ],
      true,
    );
    // The armour slot this hero's class leaves empty is not shown.
    expect(sockets.worn.map((spec) => spec.ref.group)).toEqual(['weapon']);
    expect(sockets.bag.map((spec) => [spec.fixed, spec.model.inert])).toEqual([
      [false, false],
      [false, false],
    ]);
    const held = sockets.bag[1]?.model;
    expect(held?.kind === 'item' ? held.removeLabel : null).not.toBeNull();
    expect(sockets.worn.every((spec) => spec.fixed && spec.model.inert)).toBe(true);
    expect(sockets.worn[0]?.model.kind === 'item' ? sockets.worn[0].model.removeLabel : 'x').toBeNull();
    const armed = equipmentSockets([row('weapon', [arms], false), row('armor', [arms], false)], true);
    expect(armed.worn.map((spec) => spec.ref.group)).toEqual(['weapon', 'armor']);
  });

  it('marks an item the picker cannot swap, a fighter’s stray tool, inert', () => {
    const tool = { occupied: true, goodId: 'tool_iron', label: 'Tool', conditionPct: null } as const;
    const [socket] = equipmentSockets([row('tool', [tool], false)], false).worn;
    expect(socket?.model).toMatchObject({ kind: 'item', inert: true });
  });
});

describe('the settler panel’s rows', () => {
  it('starts a stopped good for good on Ctrl and stops a running one', () => {
    expect(toggledProductionCount(0)).toBe(PRODUCTION_UNLIMITED);
    expect(toggledProductionCount(7)).toBe(0);
    expect(toggledProductionCount(PRODUCTION_UNLIMITED)).toBe(0);
  });

  it('fades a refused seat button with the reason and blanks a missing one', () => {
    expect(seatButton(true, '', 'Assign', 'Hint')).toMatchObject({ enabled: true, tooltip: 'Hint' });
    expect(seatButton('Scripted', '', 'Assign', 'Hint')).toMatchObject({
      enabled: false,
      tooltip: 'Scripted',
    });
    expect(seatButton(null, '', 'Assign', 'Hint')).toBeNull();
  });
});

describe('the settler head', () => {
  const model = {
    kind: 'settler',
    entityId: 7,
    name: 'Ulf',
    profession: 'Kowal',
    foreign: false,
    rename: { given: 'Ada' },
    meta: null,
  } as SettlerPanelModel;

  const keys = { orders: 'Spacja', profession: 'C' };

  it('offers the change-profession medallion only to a person who may change trade', () => {
    const head = settlerHead(model, NO_PEERS, keys, false);
    expect(head.orders).not.toBeNull();
    expect(head.profession).toBeNull();
  });

  it('keeps another seat’s person to the name alone', () => {
    const head = settlerHead({ ...model, foreign: true, rename: null }, NO_PEERS, keys, false);
    expect(head.browse).toBeNull();
    expect(head.rename).toBeNull();
    expect(head.orders).toBeNull();
  });
});
