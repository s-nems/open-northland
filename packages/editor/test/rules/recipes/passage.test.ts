import { describe, expect, it } from 'vitest';
import { MAX_PASSAGE_OBJECTS, openPath } from '../../../src/rules/recipes/passage.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Otwórz przejście', rule: 'Przejście', page: 'Przejście' };

describe('„Otwórz przejście”', () => {
  it('removes each object at its new point once the seat reached the area, then plays the sound', () => {
    const { model } = openWithScript(rulesScript());
    const places = model.main.script.places.length;
    const written = openPath(
      model,
      null,
      {
        objects: {
          kind: 'points',
          points: [
            { place: { kind: 'point', hx: 4, hy: 6 }, label: 'Przejście' },
            { place: { kind: 'point', hx: 5, hy: 7 }, label: 'Przejście' },
          ],
          replacement: null,
        },
        trigger: { kind: 'reached', who: { seat: 0 }, area: { held: 'a1' } },
        sound: { sound: 'farmerScythe', point: { held: 'p1' } },
        page: null,
      },
      NAMES,
    );
    const { script } = swapped(model, written);
    const made = script.places.slice(places);
    expect(made.map((place) => place.label)).toEqual(['Przejście', 'Przejście (2)']);
    expect(script.folders.at(-1)?.rules[0]).toMatchObject({
      active: true,
      conditions: [{ kind: 'seatInArea', seat: 0, area: 'a1' }],
      actions: [
        { kind: 'removeObject', point: made[0]?.id },
        { kind: 'removeObject', point: made[1]?.id },
        { kind: 'playSound', sound: 'farmerScythe', point: 'p1' },
      ],
    });
  });

  it('clears every object of an area after a time and shows the page, and bounds the objects one by one', () => {
    const { model } = openWithScript(rulesScript());
    const values = {
      objects: { kind: 'area', area: { held: 'a2' } },
      trigger: { kind: 'time', seconds: 120 },
      sound: null,
      page: { held: 'pg1' },
    } as const;
    const [rule] = swapped(model, openPath(model, null, values, NAMES)).script.folders.at(-1)?.rules ?? [];
    expect([rule?.conditions, rule?.actions]).toEqual([
      [{ kind: 'timePassed', seconds: 120 }],
      [
        { kind: 'removeObjectsInArea', area: 'a2', objects: 'all' },
        { kind: 'showPage', page: 'pg1', current: false },
      ],
    ]);
    const many = Array.from({ length: MAX_PASSAGE_OBJECTS + 1 }, () => ({ held: 'p1' }) as const);
    expect(() =>
      openPath(
        model,
        null,
        { ...values, objects: { kind: 'points', points: many, replacement: null } },
        NAMES,
      ),
    ).toThrow(RangeError);
  });

  it('puts the replacement in place of each object, a closed door by an open one, once a group died', () => {
    const { model } = openWithScript(rulesScript());
    const written = openPath(
      model,
      null,
      {
        objects: { kind: 'points', points: [{ held: 'p1' }], replacement: 'door_open' },
        trigger: { kind: 'died', people: { held: 'gp200' } },
        sound: null,
        page: null,
      },
      NAMES,
    );
    const [rule] = swapped(model, written).script.folders.at(-1)?.rules ?? [];
    expect([rule?.conditions, rule?.actions]).toEqual([
      [{ kind: 'groupGone', group: 'gp200' }],
      [
        { kind: 'removeObject', point: 'p1' },
        { kind: 'placeObject', point: 'p1', object: 'door_open', size: 1, force: true },
      ],
    ]);
  });
});
