// @vitest-environment jsdom

import { openMapModel } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../editor/test/fixtures/map.js';
import type { PlayerChoices } from '../../../../src/units/choices.js';
import { click, openObjectsStage, pickIn, useObjectsStageDom } from '../../../support/objects-stage.js';
import { CHOICES, HQ } from '../../../support/players-stage.js';

useObjectsStageDom();

describe('a building’s set, look and stage', () => {
  const PYRAMID = 'pyramid';
  const PYRAMID_STAGES = 3;
  /** The looks of the fixture: the Vikings' headquarters plain, as a hall and burnt, which only maps place;
   *  an older Viking set with its own; and a pyramid of three stages every nation shares. */
  const LOOKS = [
    { set: 'viking', houseType: HQ, variant: undefined, stages: 1, mapOnly: false },
    { set: 'viking', houseType: HQ, variant: 'hall', stages: 1, mapOnly: false },
    { set: 'viking', houseType: HQ, variant: 'burnt', stages: 1, mapOnly: true },
    { set: 'viking_old', houseType: HQ, variant: undefined, stages: 1, mapOnly: false },
    { set: 'wonders', houseType: PYRAMID, variant: undefined, stages: PYRAMID_STAGES, mapOnly: false },
  ];
  const SETS = [
    { id: 'viking', nation: 'viking' },
    { id: 'viking_old', nation: 'viking' },
    { id: 'wonders', nation: undefined },
  ];
  const lookHouse = (look: (typeof LOOKS)[number], stage = 0) => ({
    houseType: look.houseType,
    set: look.set,
    ...(look.variant === undefined ? {} : { variant: look.variant }),
    ...(stage > 0 ? { stage } : {}),
  });
  const pair = (set: string, houseType: string) =>
    LOOKS.filter((look) => look.set === set && look.houseType === houseType);
  const placed = (set: string, houseType: string) => {
    const look = pair(set, houseType).find((each) => !each.mapOnly);
    return look === undefined ? undefined : lookHouse(look, houseType === PYRAMID ? look.stages - 1 : 0);
  };
  const choices: PlayerChoices = {
    ...CHOICES,
    wonders: [{ slug: PYRAMID, name: 'Piramida', tribe: '' }],
    name: (kind, slug) =>
      slug === PYRAMID ? 'Piramida' : slug === HQ ? 'Kwatera' : CHOICES.name(kind, slug),
    houseType: (house) =>
      house.houseType === PYRAMID
        ? { building: PYRAMID, look: 2, typeId: 2, tribe: 1, record: PYRAMID }
        : CHOICES.houseType(house),
    houseNation: (house) => SETS.find(({ id }) => id === house.set)?.nation,
    buildingSets: SETS,
    typesIn: (set) => [...new Set(LOOKS.filter((look) => look.set === set).map((look) => look.houseType))],
    setsWith: (houseType) => SETS.filter(({ id }) => pair(id, houseType).length > 0),
    looksOf: (house) =>
      pair(house.set, house.houseType).map((look) => ({
        house: lookHouse(look),
        variant: look.variant,
        stages: look.stages,
        mapOnly: look.mapOnly,
      })),
    houseIn: placed,
    inSet: (house, set) => {
      const look = pair(set, house.houseType).find((each) => each.variant === house.variant);
      return look === undefined ? placed(set, house.houseType) : lookHouse(look);
    },
  };

  it('moves a placed building to another set, look and stage, one undo step each', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const added = [
      { id: 'u8', kind: 'building', hx: 3, hy: 3, seat: 0, houseType: HQ, set: 'viking' },
      { id: 'u9', kind: 'building', hx: 7, hy: 7, seat: 0, houseType: PYRAMID, set: 'wonders', stage: 2 },
    ] as const;
    model.setDocument(null, 'script', { ...script, units: [...script.units, ...added] }, ['units']);
    const { stage, history, canvas } = await openObjectsStage(model, undefined, undefined, null, choices);
    const unit = (id: string) => model.main.script.units.find((each) => each.id === id);
    const inspector = () =>
      [...stage.element.querySelectorAll<HTMLElement>('.editor-objects__properties')].find(
        (view) => !view.hidden,
      ) ?? null;
    click(canvas, 3, 3);
    inspector()?.querySelector<HTMLButtonElement>('[data-key="unit.look.hall"]')?.click();
    expect(unit('u8')).toMatchObject({ set: 'viking', variant: 'hall' });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.look');
    pickIn(inspector(), 'unit.set', 'Wiking (viking_old)');
    expect(unit('u8')).toMatchObject({ set: 'viking_old' });
    expect(unit('u8')).not.toHaveProperty('variant');
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.set');
    click(canvas, 7, 7);
    pickIn(inspector(), 'unit.stage', '2: w budowie');
    expect(unit('u9')).toMatchObject({ stage: 1 });
    expect(history.nextUndo?.name.key).toBe('objects.properties.steps.stage');
    stage.dispose();
  });
});
