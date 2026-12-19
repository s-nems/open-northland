// @vitest-environment jsdom

import { formatMessage } from '@open-northland/i18n';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { oneSeatScript } from '../../../../../editor/test/fixtures/players.js';
import { loadEditorMessages } from '../../../../src/i18n/index.js';
import { type Building, buildingHealthRows } from '../../../../src/stages/objects/owned/condition.js';

const TYPE_POOL = 800;
const OWN_POOL = 9000;
const HALF_PCT = 50;
const HOME: Building = {
  id: 'u1',
  kind: 'building',
  hx: 4,
  hy: 4,
  seat: 0,
  houseType: 'home',
  set: 'viking',
};
const CAPTIONS = { hitpoints: 'Punkty życia', condition: 'Zdrowie (%)' };

const buildingsOf = (script: ScriptDocument): Building[] =>
  script.units.filter((unit): unit is Building => unit.kind === 'building');

describe("a building's pool and condition", () => {
  it('shows its own pool over its type’s, reads the condition’s hit points of it and gives the type’s back', async () => {
    const words = await loadEditorMessages('pol');
    let script: ScriptDocument = {
      ...oneSeatScript([]),
      units: [{ ...HOME, hitpoints: OWN_POOL, conditionPct: HALF_PCT }],
    };
    const commits: string[] = [];
    const block = document.createElement('div');
    block.append(
      ...buildingHealthRows(
        { words, choices: { hitpoints: () => TYPE_POOL } },
        buildingsOf(script),
        CAPTIONS,
        () => script,
        (next, step) => {
          script = next;
          commits.push(step);
        },
      ),
    );
    expect(block.querySelector<HTMLInputElement>('input[data-key="unit.buildingHitpoints"]')?.value).toBe(
      String(OWN_POOL),
    );
    expect(block.textContent).toContain(
      formatMessage(words.objects.properties.conditionHitpoints, { hitpoints: OWN_POOL / 2, max: OWN_POOL }),
    );
    block.querySelector<HTMLButtonElement>('[data-key="unit.buildingHitpoints.reset"]')?.click();
    expect(buildingsOf(script)).toEqual([{ ...HOME, conditionPct: HALF_PCT }]);
    expect(commits).toEqual(['hitpoints']);
  });

  it('offers no pool of its own to a type without hit points', async () => {
    const words = await loadEditorMessages('pol');
    const script: ScriptDocument = { ...oneSeatScript([]), units: [HOME] };
    const rows = buildingHealthRows(
      { words, choices: { hitpoints: () => undefined } },
      buildingsOf(script),
      CAPTIONS,
      () => script,
      () => undefined,
    );
    expect(rows.map((row) => row.querySelector('input')?.dataset.key)).toEqual(['unit.condition']);
  });
});
