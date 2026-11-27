import { describe, expect, it } from 'vitest';
import {
  LANDING_REACH,
  type Reinforcements,
  reinforcements,
} from '../../../src/rules/recipes/reinforcements.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = {
  folder: 'Posiłki',
  rule: 'Posiłki',
  page: 'Posiłki',
  men: 'Posiłki',
  ship: 'Statek posiłków',
  ashore: 'Posiłki wysiadają',
  arrived: 'Posiłki przybyły',
  landing: 'Przybycie posiłków',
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
    const [rule] =
      swapped(model, reinforcements(model, null, BY_LAND, NAMES)).script.folders.at(-1)?.rules ?? [];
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

  it('brings them by ship and lets them ashore once all are aboard; the camera and the page wait for the arrival', () => {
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
      page: { held: 'pg1' },
    };
    const { script } = swapped(model, reinforcements(model, null, values, NAMES));
    const [board, at, landing] = script.places.slice(-3);
    const [men, ship] = script.groups.slice(-2);
    expect([men?.kind, men?.label, ship?.kind, ship?.label]).toEqual([
      'people',
      'Posiłki',
      'vehicles',
      'Statek posiłków',
    ]);
    // The arrival is seen within its reach round the arrival point.
    expect(landing).toMatchObject({
      kind: 'area',
      hx: 10,
      hy: 12,
      range: LANDING_REACH,
      label: 'Przybycie posiłków',
    });
    const [sail, ashore, seen] = script.folders.at(-1)?.rules ?? [];
    expect(sail).toMatchObject({
      label: 'Posiłki',
      active: true,
      conditions: [{ op: 'TimeGone', seconds: 900 }],
    });
    expect(sail?.actions).toEqual([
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
      { op: 'ActivateMission', rule: ashore?.id },
      { op: 'ActivateMission', rule: seen?.id },
    ]);
    expect(ashore).toMatchObject({
      label: 'Posiłki wysiadają',
      active: false,
      conditions: [{ op: 'IsHumanInVehicle', people: men?.id, vehicles: ship?.id }],
      actions: [{ op: 'DetachHumanFromVehicle', people: men?.id }],
    });
    expect(seen).toMatchObject({
      label: 'Posiłki przybyły',
      active: false,
      conditions: [{ op: 'FindPosByHumans', people: men?.id, area: landing?.id }],
      actions: [
        { op: 'SetCameraPosition', point: 'p1' },
        { op: 'PlayCutscene', page: 'pg1', replay: false },
      ],
    });
  });

  it('by ship without a camera or a page writes no rule that waits for the arrival', () => {
    const { model } = openWithScript(rulesScript());
    const ship = { vehicleType: 'ship_small', seats: 19, at: { held: 'p1' }, board: { held: 'p1' } } as const;
    const values: Reinforcements = { ...BY_LAND, ship, camera: false };
    const { script } = swapped(model, reinforcements(model, null, values, NAMES));
    expect(script.folders.at(-1)?.rules.map((rule) => rule.label)).toEqual(['Posiłki', 'Posiłki wysiadają']);
  });

  it('numbers the men and the ship apart, so the ship’s commander, who carries its number, is none of the men', () => {
    const { model } = openWithScript(rulesScript());
    const ship = { vehicleType: 'ship_small', seats: 19, at: { held: 'p1' }, board: { held: 'p1' } } as const;
    // A vehicle group of the map holds the lowest number the people's own space lacks.
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      { ...script, groups: [...script.groups, { id: 'g9', kind: 'vehicles', number: 1 }] },
      ['rules'],
    );
    const written = swapped(
      model,
      reinforcements(model, null, { ...BY_LAND, ship, camera: false }, NAMES),
    ).script;
    const [men, vessel] = written.groups.slice(-2);
    // The men skip 1, which the vehicles hold; the ship skips 1, its own space's, and 2, the men's.
    expect([men?.kind, men?.number, vessel?.kind, vessel?.number]).toEqual(['people', 2, 'vehicles', 3]);
  });

  it('refuses no men, or more than the ship seats', () => {
    const { model } = openWithScript(rulesScript());
    expect(() => reinforcements(model, null, { ...BY_LAND, troops: [] }, NAMES)).toThrow(RangeError);
    const ship = { vehicleType: 'ship_big', seats: 9, at: { held: 'p1' }, board: { held: 'p1' } } as const;
    expect(() => reinforcements(model, null, { ...BY_LAND, ship }, NAMES)).toThrow(RangeError);
  });
});
