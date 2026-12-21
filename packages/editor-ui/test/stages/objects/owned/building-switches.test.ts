// @vitest-environment jsdom

import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { oneSeatScript } from '../../../../../editor/test/fixtures/players.js';
import { loadEditorMessages } from '../../../../src/i18n/index.js';
import { buildingSwitchRows } from '../../../../src/stages/objects/owned/building-switches.js';
import type { Building } from '../../../../src/stages/objects/owned/condition.js';

const HOME: Building = {
  id: 'u1',
  kind: 'building',
  hx: 4,
  hy: 4,
  seat: 0,
  houseType: 'home',
  set: 'viking',
};
const HOLD = '[data-key="unit.noUpgrade"]';
const UNLIMITED = '[data-key="unit.noStockLimit"]';

const buildingsOf = (script: ScriptDocument): Building[] =>
  script.units.filter((unit): unit is Building => unit.kind === 'building');

const holder = (rows: readonly HTMLElement[]): HTMLElement => {
  const box = document.createElement('div');
  box.append(...rows);
  return box;
};

describe("a building's switches", () => {
  it('set every selected building at once, each switch standing only where every one can take it', async () => {
    const words = await loadEditorMessages('pol');
    const other: Building = { ...HOME, id: 'u2', hx: 8, noUpgrade: true };
    let script: ScriptDocument = { ...oneSeatScript([]), units: [HOME, other] };
    const steps: string[] = [];
    const box = holder(
      buildingSwitchRows(
        { words, choices: { upgrades: () => true, unlimitedStock: () => true } },
        buildingsOf(script),
        () => script,
        (next, flag) => {
          script = next;
          steps.push(flag);
        },
      ),
    );
    const hold = box.querySelector<HTMLButtonElement>(HOLD);
    // „różne” reads as off, so a press holds them all.
    expect(hold?.getAttribute('aria-checked')).toBe('false');
    hold?.click();
    box.querySelector<HTMLButtonElement>(UNLIMITED)?.click();
    expect(buildingsOf(script)).toEqual([
      { ...HOME, noUpgrade: true, noStockLimit: true },
      { ...other, noUpgrade: true, noStockLimit: true },
    ]);
    expect(steps).toEqual(['noUpgrade', 'noStockLimit']);
    const placed = buildingsOf(script);
    const offered = holder(
      buildingSwitchRows(
        { words, choices: { upgrades: (house) => house !== placed[1], unlimitedStock: () => true } },
        placed,
        () => script,
        () => undefined,
      ),
    );
    expect(offered.querySelector(HOLD)).toBeNull();
    expect(offered.querySelector(UNLIMITED)?.getAttribute('aria-checked')).toBe('true');
  });
});
