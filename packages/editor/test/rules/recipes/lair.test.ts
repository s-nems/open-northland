import { describe, expect, it } from 'vitest';
import { animalLair, LAIR_RANGE } from '../../../src/rules/recipes/lair.js';
import { repeatTimes } from '../../../src/rules/script/repeat.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Legowisko', full: 'Legowisko pełne', spawn: 'Legowisko', area: 'Legowisko' };
const SECONDS = 120;
const MOST = 6;
/** The fixed territory, no breeding and the narrow stay range of a lair's animal. */
const LAIR_TRAITS = 7;

describe('„Legowisko zwierząt”', () => {
  it('adds a grown wild animal at the point each pause while fewer than the most live in the area', () => {
    const { model } = openWithScript(rulesScript());
    const places = model.main.script.places.length;
    const written = animalLair(
      model,
      null,
      { point: { held: 'p1' }, species: 'wolves', seconds: SECONDS, most: MOST, range: LAIR_RANGE },
      NAMES,
    );
    const { script } = swapped(model, written);
    const [area] = script.places.slice(places);
    expect(area).toMatchObject({ kind: 'area', hx: 10, hy: 12, range: LAIR_RANGE, label: 'Legowisko' });
    const [full, spawn] = script.folders.at(-1)?.rules ?? [];
    expect(full).toEqual({
      id: full?.id,
      label: 'Legowisko pełne',
      active: false,
      visible: false,
      require: 'none',
      conditions: [
        { op: 'NumberOfAnimalsInArea', player: 'wild', tribe: 'wolves', amount: MOST, area: area?.id },
      ],
      actions: [],
    });
    expect(spawn).toEqual({
      id: spawn?.id,
      label: 'Legowisko',
      active: true,
      visible: false,
      require: 'all',
      repeat: true,
      conditions: [
        { op: 'CheckMission', rule: full?.id },
        { op: 'TimeGone', seconds: SECONDS },
      ],
      actions: [
        {
          op: 'SetAnimal',
          player: 'wild',
          tribe: 'wolves',
          job: 'adult_animal',
          point: 'p1',
          animals: 'untagged',
          behaviour: LAIR_TRAITS,
        },
      ],
    });
    // The time stands last, so the editor reads it as the spawner's pause.
    if (spawn !== undefined) expect(repeatTimes(spawn)).toEqual({ pause: 1, interval: undefined });
  });
});
