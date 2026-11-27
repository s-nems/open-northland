import { describe, expect, it } from 'vitest';
import { type Reinforcements, reinforcements } from '../../../src/rules/recipes/reinforcements.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = {
  folder: 'Posiłki',
  rule: 'Posiłki',
  page: 'Posiłki',
  men: 'Posiłki',
  ship: 'Statek posiłków',
};
const BY_LAND: Reinforcements = {
  player: 0,
  tribe: 'viking',
  troops: [
    { job: 'soldier_sword_long', amount: 6 },
    { job: 'soldier_bow_long', amount: 4 },
  ],
  arrival: { held: 'p1' },
  ship: null,
  trigger: { kind: 'time', seconds: 900 },
  camera: true,
  page: null,
};

describe('„Posiłki”', () => {
  it('gives the seat its men at the arrival point by land, then moves the camera there', () => {
    const { model } = openWithScript(rulesScript());
    const [rule] = swapped(model, reinforcements(model, BY_LAND, NAMES)).script.folders.at(-1)?.rules ?? [];
    const man = {
      op: 'SetHumanX',
      player: 0,
      tribe: 'viking',
      point: 'p1',
      people: 'untagged',
      behaviour: 0,
    };
    expect(rule).toMatchObject({
      active: true,
      conditions: [{ op: 'TimeGone', seconds: 900 }],
      actions: [
        { ...man, job: 'soldier_sword_long', amount: 6 },
        { ...man, job: 'soldier_bow_long', amount: 4 },
        { op: 'SetCameraPosition', point: 'p1' },
      ],
    });
  });

  it('brings them by ship: on the shore into their group, a ship with its commander, aboard, moored at the arrival', () => {
    const { model } = openWithScript(rulesScript());
    const values: Reinforcements = {
      ...BY_LAND,
      troops: [{ job: 'soldier_sword_long', amount: 5 }],
      ship: {
        vehicleType: 'ship_small',
        seats: 19,
        at: { place: { kind: 'point', hx: 30, hy: 30 }, label: 'Statek' },
        board: { place: { kind: 'point', hx: 26, hy: 30 }, label: 'Nabrzeże' },
      },
      camera: false,
      page: { held: 'pg1' },
    };
    const { script } = swapped(model, reinforcements(model, values, NAMES));
    const [board, at] = script.places.slice(-2);
    const [men, ship] = script.groups.slice(-2);
    expect([men?.kind, men?.label, ship?.kind, ship?.label]).toEqual([
      'people',
      'Posiłki',
      'vehicles',
      'Statek posiłków',
    ]);
    expect(script.folders.at(-1)?.rules[0]?.actions).toEqual([
      {
        op: 'SetHumanX',
        player: 0,
        tribe: 'viking',
        job: 'soldier_sword_long',
        point: board?.id,
        people: men?.id,
        behaviour: 0,
        amount: 5,
      },
      {
        op: 'SetVehicle',
        player: 0,
        tribe: 'viking',
        vehicleType: 'ship_small',
        point: at?.id,
        vehicles: ship?.id,
        withCaptain: true,
      },
      { op: 'AttachHumanToVehicle', people: men?.id, vehicles: ship?.id },
      { op: 'DockVehicle', vehicles: ship?.id, point: 'p1' },
      { op: 'PlayCutscene', page: 'pg1', replay: false },
    ]);
  });

  it('refuses no men, or more than the ship seats', () => {
    const { model } = openWithScript(rulesScript());
    expect(() => reinforcements(model, { ...BY_LAND, troops: [] }, NAMES)).toThrow(RangeError);
    const ship = { vehicleType: 'ship_big', seats: 9, at: { held: 'p1' }, board: { held: 'p1' } } as const;
    expect(() => reinforcements(model, { ...BY_LAND, ship }, NAMES)).toThrow(RangeError);
  });
});
