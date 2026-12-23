// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../editor/test/fixtures/rules.js';
import {
  buttonNamed,
  click,
  key,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../support/rules-stage.js';

const control = (name: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[data-focus]')].find(
    (node) => node.dataset.focus === name,
  );
  if (found === undefined) throw new Error(`no control ${name}`);
  return found;
};
const dialogInputs = () => [...document.querySelectorAll<HTMLInputElement>('dialog input')];
const type = (input: HTMLInputElement | undefined, text: string) => {
  if (input === undefined) throw new Error('no field');
  input.value = text;
  input.dispatchEvent(new Event('input'));
};

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the map of the opened rule', () => {
  it('makes an area picked and dragged on the map, named and set in the slot, as one undo step', async () => {
    const { model, history, map } = await openRulesStage();
    click(ruleRow(2));
    click(control('conditions:0:slot:area'));
    click(buttonNamed('Wskaż na mapie nowy obszar'));
    expect(map.armed()?.drag).toBe('range');
    map.armed()?.dragging?.({ col: 30, row: 40 }, 4);
    expect(map.previewed()).toMatchObject({ hx: 30, hy: 40, size: 4, lit: true });
    map.click(30, 40, 4);
    const [x, y, range, name] = dialogInputs();
    expect([x?.value, y?.value, range?.value, name?.value]).toEqual(['30', '40', '4', 'Obszar 3']);
    type(range, '6');
    expect(map.previewed()).toMatchObject({ size: 6 });
    type(name, 'Przełęcz');
    key(name as HTMLInputElement, { key: 'Enter' });
    expect(model.main.script.places.at(-1)).toEqual({
      id: 'a3',
      kind: 'area',
      hx: 30,
      hy: 40,
      range: 6,
      label: 'Przełęcz',
    });
    expect(rulesOf(model)[1]?.conditions[0]).toMatchObject({ area: 'a3' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.newArea');
    expect(map.marks()?.places.map((place) => place.label)).toEqual(['Przełęcz']);
    expect(map.previewed()).toBeNull();
    expect(map.revealed()).toEqual([[30, 40]]);
    history.undo();
    expect(model.main.script.places.map((place) => place.id)).toEqual(['p1', 'a1', 'a2', 'sq1']);
    expect(rulesOf(model)[1]?.conditions[0]).toMatchObject({ area: 'a1' });
  });

  it('puts the placements clicked into the group while the map stays armed, and says when none stands there', async () => {
    const { model, history, map, toasts } = await openRulesStage();
    click(ruleRow(3));
    click(control('actions:0:slot:group'));
    click(buttonNamed('Wskaż na mapie, kto należy do grupy'));
    expect(map.marks()?.members.every((member) => member.lit)).toBe(true);
    map.click(7, 6);
    expect(model.main.script.units[2]).toMatchObject({ id: 'u3', group: 'gp200' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.joinGroup');
    map.click(30, 30);
    expect(toasts.at(-1)).toBe('Tu nie stoi nic, co ta grupa może objąć.');
    expect(map.armed()).not.toBeNull();
    map.cancel();
    expect(map.marks()?.members.every((member) => !member.lit)).toBe(true);
  });
});

/** The fixture with person `u3` in a people group of its own, „Zwiad”. */
function scouting() {
  const script = rulesScript();
  return {
    ...script,
    groups: [...script.groups, { id: 'gp7' as const, kind: 'people' as const, label: 'Zwiad' }],
    units: script.units.map((unit) => (unit.id === 'u3' ? { ...unit, group: 'gp7' as const } : unit)),
  };
}
const primaryButton = () => document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
const armArea = () => {
  click(control('conditions:0:slot:area'));
  click(buttonNamed('Wskaż na mapie nowy obszar'));
};

describe('a pick armed for a slot', () => {
  it('ends when another rule opens, when the script changes and when an undo takes its group away', async () => {
    const { model, history, map } = await openRulesStage();
    click(ruleRow(2));
    armArea();
    click(ruleRow(3));
    expect(map.armed()).toBeNull();
    click(ruleRow(2));
    armArea();
    click(control('actions:2:remove'));
    expect(map.armed()).toBeNull();
    click(ruleRow(3));
    click(control('actions:0:slot:group'));
    click(buttonNamed('Nowa grupa ludzi'));
    key(dialogInputs()[0] as HTMLInputElement, { key: 'Enter' });
    click(control('actions:0:slot:group'));
    click(buttonNamed('Wskaż na mapie, kto należy do grupy'));
    expect(map.armed()).not.toBeNull();
    history.undo();
    expect(model.main.script.groups).toHaveLength(2);
    expect(map.armed()).toBeNull();
  });

  it('refuses a position off the map, a size it cannot take and a name taken, the preview kept', async () => {
    const { map } = await openRulesStage();
    click(ruleRow(2));
    armArea();
    // The fixture's lattice is 6 by 4 nodes.
    map.click(3, 2, 4);
    const [x, y, range, name] = dialogInputs();
    type(x, 'abc');
    expect(primaryButton()?.disabled).toBe(true);
    expect(x?.closest('label')?.textContent).toContain('Wpisz liczbę całkowitą.');
    type(x, '5');
    type(y, '99999');
    expect(y?.closest('label')?.textContent).toContain('Najwięcej 3.');
    expect(map.previewed()).toMatchObject({ hx: 5, hy: 2 });
    type(y, '1');
    type(range, '0');
    expect(range?.closest('label')?.textContent).toContain('Najmniej 1.');
    type(range, '5');
    expect(primaryButton()?.disabled).toBe(false);
    type(name, 'Wioska');
    expect(name?.closest('label')?.textContent).toContain('Taka nazwa już jest.');
    expect(primaryButton()?.disabled).toBe(true);
  });
});

describe('members picked on the map', () => {
  it('takes a placement from another group saying so, and a member clicked again leaves', async () => {
    const { model, history, map, toasts } = await openRulesStage(scouting());
    click(ruleRow(3));
    click(control('actions:0:slot:group'));
    click(buttonNamed('Wskaż na mapie, kto należy do grupy'));
    expect(map.armed()?.end).toBe('Zakończ');
    map.click(6, 6);
    expect(model.main.script.units[2]).toMatchObject({ id: 'u3', group: 'gp200' });
    expect(toasts.at(-1)).toBe('Przeniesiono z grupy „Zwiad”.');
    map.click(6, 6);
    expect(model.main.script.units[2]).not.toHaveProperty('group');
    expect(toasts.at(-1)).toBe('Usunięto z grupy „Bjarni”.');
    expect(history.nextUndo?.name.key).toBe('rules.steps.leaveGroup');
    expect(map.armed()).not.toBeNull();
  });
});
