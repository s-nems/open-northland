// @vitest-environment jsdom

import type { Group, Unit } from '@open-northland/data/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { siegeScript } from '../../../../../../../editor/test/fixtures/siege.js';
import { memberAt } from '../../../../../../src/entries/editor/stages/rules/slots/map-picks.js';
import {
  buttonNamed,
  click,
  key,
  openRulesStage,
  ruleRow,
  rulesOf,
  stubRulesLayout,
} from '../../../../../support/rules-stage.js';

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

/** The fixture with a condition that measures a range between two groups. */
function measuring() {
  const script = rulesScript();
  const [start, end] = script.folders;
  if (start === undefined || end === undefined) throw new Error('no folders');
  const [r1, ...rest] = start.rules;
  if (r1 === undefined) throw new Error('no rule');
  const near = { op: 'FindHumansByHumans', people: 'g1', otherPeople: 'g1', range: 5 } as const;
  return { ...script, folders: [{ ...start, rules: [{ ...r1, conditions: [near] }, ...rest] }, end] };
}

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the map of the opened rule', () => {
  it('draws the places of the open rule by name and the members of its groups in their owner colour', async () => {
    const { map } = await openRulesStage();
    click(ruleRow(2));
    expect(map.marks()).toEqual({
      places: [{ kind: 'area', hx: 20, hy: 22, size: 5, label: 'Wioska', lit: false }],
      members: [{ hx: 2, hy: 2, round: true, colour: 0, label: 'Bjarni', lit: false }],
    });
  });

  it('makes an area picked and dragged on the map, named and set in the slot, as one undo step', async () => {
    const { model, history, map } = await openRulesStage();
    click(ruleRow(2));
    click(control('conditions:0:slot:area'));
    click(buttonNamed('Wskaż na mapie nowy obszar'));
    expect(map.armed()?.drag).toBe('range');
    map.armed()?.dragging?.({ col: 30, row: 40 }, 4);
    expect(map.marks()?.places.at(-1)).toMatchObject({ hx: 30, hy: 40, size: 4, lit: true });
    map.click(30, 40, 4);
    const [x, y, range, name] = dialogInputs();
    expect([x?.value, y?.value, range?.value, name?.value]).toEqual(['30', '40', '4', 'Obszar 3']);
    type(range, '6');
    expect(map.marks()?.places.at(-1)).toMatchObject({ size: 6 });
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
    history.undo();
    expect(model.main.script.places.map((place) => place.id)).toEqual(['p1', 'a1', 'a2', 'sq1']);
    expect(rulesOf(model)[1]?.conditions[0]).toMatchObject({ area: 'a1' });
  });

  it('gives a plain click an area of ten hexes, and leaves nothing made when the dialog is left', async () => {
    const { model, map } = await openRulesStage();
    click(ruleRow(2));
    click(control('conditions:0:slot:area'));
    click(buttonNamed('Wskaż na mapie nowy obszar'));
    map.click(3, 4);
    expect(dialogInputs()[2]?.value).toBe('10');
    click(buttonNamed('Anuluj'));
    expect(model.main.script.places).toHaveLength(4);
    expect(map.marks()?.places.every((place) => !place.lit)).toBe(true);
  });

  it('puts the placements clicked into the group while the map stays armed, and says when none stands there', async () => {
    const { model, history, map, toasts } = await openRulesStage();
    click(ruleRow(3));
    click(control('actions:0:slot:people'));
    click(buttonNamed('Wskaż na mapie, kto należy do grupy'));
    expect(map.marks()?.members.every((member) => member.lit)).toBe(true);
    map.click(7, 6);
    expect(model.main.script.units[2]).toMatchObject({ id: 'u3', group: 'g1' });
    expect(history.nextUndo?.name.key).toBe('rules.steps.joinGroup');
    map.click(30, 30);
    expect(toasts.at(-1)).toBe('Tu nie stoi nic, co ta grupa może objąć.');
    expect(map.armed()).not.toBeNull();
    map.cancel();
    expect(map.marks()?.members.every((member) => !member.lit)).toBe(true);
  });

  it('draws a range round the first member of the line group while it is typed', async () => {
    const { map } = await openRulesStage(measuring());
    click(ruleRow(1));
    click(control('conditions:0:slot:range'));
    expect(map.marks()?.places.at(-1)).toMatchObject({ kind: 'area', hx: 2, hy: 2, size: 5, lit: true });
    type(document.querySelector<HTMLInputElement>('.editor-slot-menu input') ?? undefined, '8');
    expect(map.marks()?.places.at(-1)).toMatchObject({ size: 8, label: '8 hexów' });
  });
});

/** The fixture with person `u3` in a people group of its own, „Zwiad”. */
function scouting() {
  const script = rulesScript();
  return {
    ...script,
    groups: [...script.groups, { id: 'g3' as const, kind: 'people' as const, number: 7, label: 'Zwiad' }],
    units: script.units.map((unit) => (unit.id === 'u3' ? { ...unit, group: 'g3' as const } : unit)),
  };
}
const primaryButton = () => document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
const armArea = () => {
  click(control('conditions:0:slot:area'));
  click(buttonNamed('Wskaż na mapie nowy obszar'));
};

describe('a pick armed for a slot', () => {
  it('names the slot in its short banner, the sentence in its tooltip', async () => {
    const { map } = await openRulesStage();
    click(ruleRow(2));
    armArea();
    expect(map.armed()?.purpose).toBe('Wskaż na mapie: obszar');
    expect(map.armed()?.detail).toContain('ktoś z grupy „Bjarni” jest w obszarze „Wioska”');
  });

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
    click(control('actions:0:slot:people'));
    click(buttonNamed('Nowa grupa'));
    key(dialogInputs()[0] as HTMLInputElement, { key: 'Enter' });
    click(control('actions:0:slot:people'));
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
    expect(map.marks()?.places.at(-1)).toMatchObject({ hx: 5, hy: 2 });
    type(y, '1');
    type(range, '0');
    expect(range?.closest('label')?.textContent).toContain('Najmniej 1.');
    type(range, '5');
    expect(primaryButton()?.disabled).toBe(false);
    type(name, 'Wioska');
    expect(name?.closest('label')?.textContent).toContain('Taka nazwa już jest.');
    expect(primaryButton()?.disabled).toBe(true);
  });

  it('goes back to the armed map when the naming dialog is left, and a second Esc ends it', async () => {
    const { model, map } = await openRulesStage();
    click(ruleRow(2));
    armArea();
    map.click(3, 4);
    click(buttonNamed('Anuluj'));
    expect(map.armed()).not.toBeNull();
    map.click(5, 6);
    expect(dialogInputs()[0]?.value).toBe('5');
    click(buttonNamed('Anuluj'));
    map.cancel();
    expect(map.armed()).toBeNull();
    expect(model.main.script.places).toHaveLength(4);
  });
});

describe('members picked on the map', () => {
  it('takes a placement from another group saying so, and a member clicked again leaves', async () => {
    const { model, history, map, toasts } = await openRulesStage(scouting());
    click(ruleRow(3));
    click(control('actions:0:slot:people'));
    click(buttonNamed('Wskaż na mapie, kto należy do grupy'));
    expect(map.armed()?.end).toBe('Zakończ');
    map.click(6, 6);
    expect(model.main.script.units[2]).toMatchObject({ id: 'u3', group: 'g1' });
    expect(toasts.at(-1)).toBe('Przeniesiono z grupy „Zwiad”.');
    map.click(6, 6);
    expect(model.main.script.units[2]).not.toHaveProperty('group');
    expect(toasts.at(-1)).toBe('Usunięto z grupy „Bjarni”.');
    expect(history.nextUndo?.name.key).toBe('rules.steps.leaveGroup');
    expect(map.armed()).not.toBeNull();
  });
});

describe('the map of the Dodatki tab', () => {
  it('draws the siege points while the tab shows, and writes the point picked for a field', async () => {
    const { model, map } = await openRulesStage(siegeScript());
    const tabs = [...document.querySelectorAll<HTMLButtonElement>('.editor-tabs .on-tab')];
    click(tabs.at(-1) as HTMLButtonElement);
    const labels = () => map.marks()?.places.map((place) => `${place.label} ${place.hx},${place.hy}`);
    expect(labels()).toEqual([
      'Punkt twierdzy 4,2',
      'Chorągiewka tragarzy 4,2',
      'Dokąd maszeruje 1 1,1',
      'Na morzu 1.1 0,0',
      'Na brzegu 1.1 1,0',
      'Dokąd maszeruje 2 5,3',
    ]);
    click(document.querySelector('button[aria-label="Wskaż na mapie"]') as HTMLButtonElement);
    expect(map.armed()?.purpose).toBe('Wskaż na mapie: Punkt twierdzy');
    map.click(9, 7);
    expect(model.main.script.modules.siege?.stronghold).toMatchObject({ x: 9, y: 7 });
    expect(labels()?.[0]).toBe('Punkt twierdzy 9,7');
    click(tabs[0] as HTMLButtonElement);
    expect(map.marks()?.places).toEqual([]);
  });
});

describe('a member picked on the map', () => {
  const group: Group = { id: 'g1', kind: 'people', number: 1 };
  const person = (id: `u${number}`, hx: number, hy: number): Unit => ({
    id,
    kind: 'person',
    hx,
    hy,
    seat: 0,
    tribe: 'viking',
    job: 'carrier',
  });

  it('is the nearest placement of the group kind within two hexes', () => {
    const building: Unit = { id: 'u9', kind: 'building', hx: 10, hy: 10, seat: 0, house: 'hq', level: 0 };
    const units = [person('u1', 13, 10), person('u2', 11, 10), building];
    expect(memberAt(units, group, { col: 10, row: 10 })).toBe('u2');
    expect(memberAt(units, group, { col: 20, row: 20 })).toBeNull();
    // Three hexes away is past reach.
    expect(memberAt([person('u1', 13, 10)], group, { col: 10, row: 10 })).toBeNull();
  });
});
