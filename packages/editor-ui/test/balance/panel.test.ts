// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { parseGeneratedContentSet } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { afterEach, describe, expect, it } from 'vitest';
import { openedFixture } from '../../../editor/test/fixtures/map.js';
import { createBalancePanel } from '../../src/balance/panel.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { contentNames } from '../../src/reading/content-names.js';

const ir = JSON.parse(readFileSync('content/ir.json', 'utf8')) as ContentIr;
const generated = parseGeneratedContentSet(ir);
if (generated === null) throw new Error('content/ir.json is not a content set');
const content = generated;

async function opened() {
  const words = await loadEditorMessages('eng');
  const { map } = openedFixture();
  const model = openMapModel(map);
  const history = createHistory();
  const names = contentNames(
    content,
    (_table, _id, fallback) => fallback ?? '',
    () => undefined,
  );
  let changed = 0;
  const panel = createBalancePanel({
    words: words.balance,
    model,
    history,
    content,
    names,
    changed: () => {
      changed += 1;
    },
  });
  document.body.append(panel.element);
  return { panel, model, history, changed: () => changed };
}

function control(
  panel: Awaited<ReturnType<typeof opened>>['panel'],
  key: string,
): HTMLInputElement | HTMLSelectElement {
  const found = panel.element.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-focus="${key}"]`);
  if (found === null) throw new Error(`no control ${key}`);
  return found;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('the balancing panel', () => {
  it('edits person hit points, weapon damage and building hit points as undo steps', async () => {
    const { panel, model, history, changed } = await opened();
    const person = control(panel, 'person-hitpoints');
    person.value = '7000';
    person.dispatchEvent(new Event('change'));
    expect(model.meta.balance?.personHitpoints).toBe(7000);
    expect(changed()).toBe(1);

    const weaponSelect = control(panel, 'weapon-select');
    weaponSelect.value = 'fist';
    weaponSelect.dispatchEvent(new Event('change'));
    const armor = control(panel, 'armor-0');
    armor.value = '1234';
    armor.dispatchEvent(new Event('change'));
    expect(model.meta.balance?.weapons).toEqual([
      { tribe: 'viking', weapon: 'fist', damage: [{ armor: 0, value: 1234 }] },
    ]);

    const buildingSelect = control(panel, 'building-select');
    buildingSelect.value = 'home_level_00';
    buildingSelect.dispatchEvent(new Event('change'));
    const hp = control(panel, 'building-hitpoints');
    hp.value = '35000';
    hp.dispatchEvent(new Event('change'));
    expect(model.meta.balance?.buildings).toEqual([{ house: 'home_level_00', hitpoints: 35000 }]);
    expect(history.nextUndo?.name).toEqual({ key: 'balance.steps.change', params: {} });
    history.undo();
    expect(model.meta.balance?.buildings).toBeUndefined();
  });

  it('refuses a value that is no whole number in the range and changes nothing', async () => {
    const { panel, model, history } = await opened();
    const person = control(panel, 'person-hitpoints');
    person.value = '0';
    person.dispatchEvent(new Event('change'));
    expect(model.meta.balance).toBeUndefined();
    expect(history.nextUndo).toBeNull();
    expect(panel.element.querySelector('[role="status"]')?.textContent).toContain('1');
    person.value = 'abc';
    person.dispatchEvent(new Event('change'));
    expect(model.meta.balance).toBeUndefined();
  });

  it('clears an override when its value is written back to the standard', async () => {
    const { panel, model } = await opened();
    const person = control(panel, 'person-hitpoints');
    person.value = '7000';
    person.dispatchEvent(new Event('change'));
    const again = control(panel, 'person-hitpoints');
    again.value = '5000';
    again.dispatchEvent(new Event('change'));
    expect(model.meta.balance).toBeUndefined();
  });
});
