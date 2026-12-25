// @vitest-environment jsdom
import { ContentSet, IR_VERSION } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { afterEach, describe, expect, it } from 'vitest';
import { openedFixture } from '../../../editor/test/fixtures/map.js';
import { createBalancePanel } from '../../src/balance/panel.js';
import { loadEditorMessages } from '../../src/i18n/index.js';
import { contentNames } from '../../src/reading/content-names.js';

/** A small hand-built content set for the balancing panel; no generated content. */
const content = ContentSet.parse({
  manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic-test-fixture' }, locale: 'eng' },
  goods: [{ typeId: 5, id: 'wood' }],
  jobs: [{ typeId: 31, id: 'soldier_unarmed' }],
  buildings: [
    {
      typeId: 11,
      id: 'home_level_00',
      kind: 'home',
      construction: [{ goodType: 5, amount: 5 }],
    },
  ],
  weapons: [
    {
      typeId: 2,
      id: 'fist',
      name: 'Fist',
      tribeType: 1,
      jobType: 31,
      damage: { '0': 100 },
    },
  ],
  buildingSets: [{ id: 'viking', nation: 1 }],
  buildingLooks: [
    {
      set: 'viking',
      typeId: 11,
      record: { tribeId: 1, editName: 'viking home' },
      stageLevels: [0],
      hitpoints: 20000,
    },
  ],
  tribes: [
    {
      typeId: 1,
      id: 'viking',
      kind: 'civilization',
      buildingSet: 'viking',
      permissions: { job: [31], house: [11], good: [5] },
    },
  ],
});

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
