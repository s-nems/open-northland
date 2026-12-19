// @vitest-environment jsdom

import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { oneSeatScript } from '../../../../../editor/test/fixtures/players.js';
import { loadEditorMessages } from '../../../../src/i18n/index.js';
import type { Building } from '../../../../src/stages/objects/owned/condition.js';
import { buildingUpgradeLockRow } from '../../../../src/stages/objects/owned/upgrade-lock.js';

const HOME: Building = {
  id: 'u1',
  kind: 'building',
  hx: 4,
  hy: 4,
  seat: 0,
  houseType: 'home',
  set: 'viking',
};
const SWITCH = '[data-key="unit.noUpgrade"]';

const buildingsOf = (script: ScriptDocument): Building[] =>
  script.units.filter((unit): unit is Building => unit.kind === 'building');

describe("a building's hold on its tier", () => {
  it('holds every selected building at once, and stands only where each has a tier to rise to', async () => {
    const words = await loadEditorMessages('pol');
    const other: Building = { ...HOME, id: 'u2', hx: 8, noUpgrade: true };
    let script: ScriptDocument = { ...oneSeatScript([]), units: [HOME, other] };
    const row = buildingUpgradeLockRow(
      { words, choices: { upgrades: () => true } },
      buildingsOf(script),
      () => script,
      (next) => {
        script = next;
      },
    );
    const toggle = row?.querySelector<HTMLButtonElement>(SWITCH);
    // „różne” reads as off, so a press holds them all.
    expect(toggle?.getAttribute('aria-checked')).toBe('false');
    toggle?.click();
    expect(buildingsOf(script)).toEqual([
      { ...HOME, noUpgrade: true },
      { ...other, noUpgrade: true },
    ]);
    const top = buildingUpgradeLockRow(
      { words, choices: { upgrades: (house) => house !== other } },
      [HOME, other],
      () => script,
      () => undefined,
    );
    expect(top).toBeNull();
  });
});
