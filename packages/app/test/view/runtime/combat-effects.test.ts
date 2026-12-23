import { type Entity, type SimEvent, Simulation } from '@open-northland/sim';
import { sandboxContent } from '@open-northland/world/game/sandbox/index';
import { expect, it, vi } from 'vitest';
import { presentCombatEffects } from '../../../src/view/runtime/combat-effects.js';

const hit: SimEvent = {
  kind: 'combatHit',
  attacker: 1 as Entity,
  target: 2 as Entity,
  damage: 10,
  targetMaxHealth: 1000,
  at: { hx: 4, hy: 6 },
};
const died: SimEvent = {
  kind: 'settlerDied',
  entity: 2 as Entity,
  cause: 'damage',
  player: 0,
  at: { hx: 4, hy: 6 },
};
const snapshot = { ...new Simulation({ seed: 1, content: sandboxContent() }).snapshot(), tick: 200 };

it('preserves individual impact clocks and a later death across a multi-tick display frame', () => {
  const presenter = { ingestCombatEffects: vi.fn() };
  presentCombatEffects(
    [
      { tick: 100, events: [hit] },
      { tick: 110, events: [died] },
    ],
    snapshot,
    presenter,
  );
  expect(presenter.ingestCombatEffects.mock.calls.map(([events, tick]) => ({ events, tick }))).toEqual([
    { events: [hit], tick: 100 },
    { events: [died], tick: 110 },
    { events: [], tick: 200 },
  ]);
});
