// @vitest-environment jsdom

import { type ScriptDocument, ScriptDocument as ScriptSchema } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { commitScriptEdit, setSiegeNumber } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { SUB_MAP } from '../../../../../../../editor/test/fixtures/map.js';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { siegeScript } from '../../../../../../../editor/test/fixtures/siege.js';
import { formatMessage } from '../../../../../../src/i18n/index.js';
import {
  click,
  control,
  input,
  notes,
  openAddons,
  settle,
  switchOf,
  tabs,
  type,
  useAddonsPage,
} from '../../../../../support/addons-tab.js';
import { focusArrivesBy, pressOnFocus } from '../../../../../support/keyboard-focus.js';

const siegeOf = (model: MapModel) => model.main.script.modules.siege;
const open = (script: ScriptDocument) => openAddons(script);

useAddonsPage();

describe('the Dodatki tab', () => {
  it('lists the add-ons with their state and opens the siege form beside them', async () => {
    const { words } = await open(siegeScript());
    const rows = [...document.querySelectorAll('.editor-addons__row')];
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'Oblężenie',
      'Dostawy uzbrojenia w czasie',
      'Bohaterowie',
      'Bez łupów po poległych',
      'Start bez wojska',
      'Tryb tej mapy',
    ]);
    expect(rows[0]?.querySelector('.editor-addons__state')?.textContent).toBe('włączone · ataki: 2');
    expect(rows[0]?.querySelector('.editor-addons__mark')?.getAttribute('data-on')).toBe('true');
    expect(document.querySelector('.editor-addon__title')?.textContent).toBe(words.kinds.siege.name);
    expect(input('guardBase').value).toBe('100');
    expect(input('launches.1.atSeconds').value).toBe('1:00:00');
  });

  it('walks the add-ons with the arrows once the keyboard put the focus there, each beside its form', async () => {
    const { words } = await open(siegeScript());
    const rows = () => [...document.querySelectorAll<HTMLButtonElement>('.editor-addons__row')];
    focusArrivesBy('keyboard');
    rows()[0]?.focus();
    expect(pressOnFocus('ArrowDown')).toBe(true);
    expect(rows().map((row) => row.getAttribute('aria-current'))).toEqual([
      'false',
      'true',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(document.activeElement).toBe(rows()[1]);
    const shown = [...document.querySelectorAll<HTMLElement>('.editor-addons__detail > *')].filter(
      (node) => !node.hidden,
    );
    expect(shown.map((node) => node.querySelector('.editor-addon__title')?.textContent)).toEqual([
      words.kinds.gearSchedule.name,
    ]);
    expect(pressOnFocus('End')).toBe(true);
    expect(rows().at(-1)?.getAttribute('aria-current')).toBe('true');
  });

  it('switches a new siege on as one undo step with its points marked to set, and off with a toast', async () => {
    const { model, history, words, toasts } = await open(rulesScript());
    expect(switchOf().getAttribute('aria-checked')).toBe('false');
    expect(input('guardBase').disabled).toBe(true);
    click(switchOf());
    expect(siegeOf(model)?.stronghold.seat).toBe(2);
    expect(history.nextUndo?.name.key).toBe('rules.addons.siege.steps.on');
    expect(input('guardBase').disabled).toBe(false);
    const unset = () =>
      [...document.querySelectorAll('.editor-addon__point[data-unset="true"] input')].map((node) =>
        node.getAttribute('data-key'),
      );
    expect(unset()).toEqual(['keepPoint.x', 'keepPoint.y', 'targets.0.march.x', 'targets.0.march.y']);
    type('keepPoint.x', '3');
    expect(unset()).toEqual(['targets.0.march.x', 'targets.0.march.y']);
    click(switchOf());
    expect(toasts).toEqual([formatMessage(words.form.offToast, { name: words.kinds.siege.name })]);
    history.undo();
    history.undo();
    expect(siegeOf(model)).toBeUndefined();
    expect(switchOf().getAttribute('aria-checked')).toBe('false');
  });

  it('keeps the values of a siege switched off for the session, and writes them when it is on again', async () => {
    const { model } = await open(siegeScript());
    type('guardBase', '75');
    click(switchOf());
    expect(siegeOf(model)).toBeUndefined();
    expect(input('guardBase').value).toBe('75');
    click(switchOf());
    expect(siegeOf(model)?.guard.base).toBe(75);
  });

  it('says it cut a value to its bound, what form it reads, and takes a pasted point', async () => {
    const { model, words } = await open(siegeScript());
    type('guardBase', '9999');
    expect(siegeOf(model)?.guard.base).toBe(2000);
    expect(notes()).toEqual([formatMessage(words.form.input.clamped, { value: '2000' })]);
    type('guardBase', '12, 40');
    expect(input('guardBase').value).toBe('2000');
    expect(notes()).toEqual([words.form.input.number]);
    type('keepPoint.x', '2, 3');
    expect(siegeOf(model)?.stronghold).toMatchObject({ x: 2, y: 3 });
  });

  it('keeps a note through the leave that said it, and lets it go when the author leaves the field again', async () => {
    const { words } = await open(siegeScript());
    const field = input('guardBase');
    field.focus();
    type('guardBase', '9999');
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(notes()).toEqual([formatMessage(words.form.input.clamped, { value: '2000' })]);
    await settle();
    field.focus();
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(notes()).toEqual([]);
  });

  it('puts back what the map holds on the first Esc and leaves the field for the form on the next', async () => {
    await open(siegeScript());
    const field = input('guardBase');
    field.focus();
    field.value = '50';
    const pressEsc = () =>
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pressEsc();
    expect(field.value).toBe('100');
    expect(document.activeElement).toBe(field);
    pressEsc();
    expect(document.activeElement).toBe(document.querySelector('.editor-addon'));
  });

  it('keeps the bulk selection of the rule list when Esc leaves a field of the form', async () => {
    await open(siegeScript());
    const [rules] = tabs();
    if (rules === undefined) throw new Error('no Reguły tab');
    click(rules);
    const rows = [...document.querySelectorAll('.editor-rules__row')];
    for (const row of rows.slice(0, 2)) click(row, { ctrlKey: true });
    const picked = () => document.querySelectorAll('.editor-rules__row[data-picked]').length;
    expect(picked()).toBe(2);
    const addons = tabs().at(-1);
    if (addons !== undefined) click(addons);
    input('guardBase').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    click(rules);
    expect(picked()).toBe(2);
  });

  it('names the attack whose time another would take, and shows again what the map holds', async () => {
    const { model, words } = await open(siegeScript());
    type('launches.0.atSeconds', '1:00:00');
    expect(notes()).toEqual([formatMessage(words.siege.refusals.sameTime, { n: 2, time: '1:00:00' })]);
    expect(input('launches.0.atSeconds').value).toBe('30:00');
    expect(siegeOf(model)?.attacks.launches.map((launch) => launch.atSeconds)).toEqual([1800, 3600]);
  });

  it('takes the focus along with a retimed attack to the row it moved to', async () => {
    await open(siegeScript());
    type('launches.0.atSeconds', '70:00');
    // Tab after the change lands in the next field of the row the attack left.
    input('launches.0.landMen').focus();
    await settle();
    expect(document.activeElement?.getAttribute('data-key')).toBe('launches.1.landMen');
    expect(input('launches.1.atSeconds').value).toBe('1:10:00');
    expect(
      document.querySelector('[data-row="launches.1"]')?.classList.contains('editor-addon__row--moved'),
    ).toBe(true);
  });

  it('hands a new row its first field and keeps the focus on a control drawn anew', async () => {
    await open(siegeScript());
    click(control<HTMLButtonElement>('launches.add'));
    expect(document.activeElement?.getAttribute('data-key')).toBe('launches.2.atSeconds');
    control<HTMLButtonElement>('waves.1.delete').focus();
    click(control<HTMLButtonElement>('waves.1.delete'));
    expect(document.activeElement?.getAttribute('data-key')).toBe('waves.add');
  });

  it('says in the picker which part a seat swaps with, and after the pick what was swapped', async () => {
    const { model, words } = await open(siegeScript());
    const options = [
      ...document.querySelectorAll('[data-key="strongholdSeat"] ~ [role="listbox"] [role="option"]'),
    ];
    const labelOf = (seat: number) =>
      options
        .map((option) => option.querySelector('.on-res-select-option-label')?.textContent ?? '')
        .find((label) => label.startsWith(`gracz ${seat} `)) ?? '';
    const pick = options.find((option) => option.textContent?.startsWith('gracz 3 '));
    if (!(pick instanceof HTMLButtonElement)) throw new Error('no seat 3 to pick');
    expect(pick.textContent).toContain(formatMessage(words.siege.swapWith, { role: 'napastnik 1' }));
    const [stronghold, raider] = [labelOf(5), labelOf(3)];
    click(pick);
    expect(siegeOf(model)?.stronghold.seat).toBe(3);
    expect(siegeOf(model)?.attacks.targets[0]?.raider).toBe(5);
    expect(notes()).toEqual([
      formatMessage(words.siege.swapped, {
        first: raider,
        firstRole: 'twierdza',
        second: stronghold,
        secondRole: 'napastnik 1',
      }),
    ]);
  });

  it("refuses a seat swap an imported siege's seats cannot take, beside the field", async () => {
    const script = siegeScript();
    const siege = script.modules.siege;
    if (siege === undefined) throw new Error('no fixture siege');
    // An imported siege may target its own stronghold seat: the swap would make a raider a target.
    const imported = ScriptSchema.parse({
      ...script,
      modules: { siege: { ...siege, stronghold: { ...siege.stronghold, seat: 0 } } },
    });
    const { words } = await open(imported);
    const pick = [
      ...document.querySelectorAll('[data-key="strongholdSeat"] ~ [role="listbox"] [role="option"]'),
    ].find((option) => option.textContent?.startsWith('gracz 3 '));
    if (pick === undefined) throw new Error('no seat 3 to pick');
    click(pick);
    expect(notes()).toEqual([words.siege.refusals.roles]);
  });

  it('warns while a written notice title is emptied, before it goes', async () => {
    const { words } = await open(siegeScript());
    const title = input('attackNotice.title');
    title.value = '';
    title.dispatchEvent(new Event('input'));
    expect(notes()).toEqual([words.form.notice.emptied]);
  });

  it('offers the Players stage while the map has too few players for a siege', async () => {
    const script = rulesScript();
    const { stages } = await open({ ...script, seats: script.seats.slice(0, 2) });
    const players = [...document.querySelectorAll<HTMLButtonElement>('.editor-addon__needs button')];
    expect(players).toHaveLength(1);
    players[0]?.click();
    expect(stages).toEqual(['players']);
  });

  it('draws the form only for changes of the siege, its texts or the players, and stops at dispose', async () => {
    const { model, history, stage } = await open(siegeScript());
    const field = input('guardBase');
    commitScriptEdit(model, history, setSiegeNumber(model.main.script, 'guardBase', 120));
    expect(field.value).toBe('120');
    stage.dispose();
    commitScriptEdit(model, history, setSiegeNumber(model.main.script, 'guardBase', 130));
    expect(field.value).toBe('120');
  });
});

describe('the Dodatki tab of a sub-map', () => {
  /** „Bez łupów po poległych”, which switches on without players. */
  const DROPS = 3;

  it("switches an add-on on and off in the sub-map's script, and lists no mode, which the main map holds", async () => {
    const { model, history, words } = await openAddons(rulesScript(), DROPS, undefined, SUB_MAP);
    const main = model.main.script;
    const names = [...document.querySelectorAll('.editor-addons__row b')].map((name) => name.textContent);
    expect(names).not.toContain(words.kinds.mode.name);
    click(switchOf());
    expect(model.subMaps.get(SUB_MAP)?.script.modules.deathDrops).toBeDefined();
    expect(model.main.script).toBe(main);
    expect(history.nextUndo?.subMap).toBe(SUB_MAP);
    click(switchOf());
    expect(model.subMaps.get(SUB_MAP)?.script.modules.deathDrops).toBeUndefined();
  });
});
