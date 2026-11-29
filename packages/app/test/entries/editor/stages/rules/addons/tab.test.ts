// @vitest-environment jsdom

import type { ScriptDocument } from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { commitScriptEdit, setSiegeNumber } from '@open-northland/editor/rules';
import { describe, expect, it } from 'vitest';
import { SUB_MAP } from '../../../../../../../editor/test/fixtures/map.js';
import { modulesScript } from '../../../../../../../editor/test/fixtures/modules.js';
import { rulesScript } from '../../../../../../../editor/test/fixtures/rules.js';
import { siegeScript } from '../../../../../../../editor/test/fixtures/siege.js';
import { isDisabled } from '../../../../../../src/hud/dom/parts/dom.js';
import { formatMessage } from '../../../../../../src/i18n/index.js';
import {
  click,
  control,
  input,
  notes,
  openAddons,
  settle,
  shownForm,
  switchOf,
  tabs,
  type,
  useAddonsPage,
} from '../../../../../support/addons-tab.js';
import { focusArrivesBy, pressOnFocus } from '../../../../../support/keyboard-focus.js';

/** „Dostawy uzbrojenia w czasie”, the form the shared behaviour of the forms is tried on. */
const GEAR = 1;
const siegeOf = (model: MapModel) => model.main.script.modules.siege;
const open = (script: ScriptDocument, addon = 0) => openAddons(script, addon);

useAddonsPage();

describe('the Mechaniki tab', () => {
  it('names the tab and lists the mechanics with their state, the siege locked beside its form', async () => {
    const { words } = await open(siegeScript());
    expect(tabs().at(-1)?.textContent).toBe('Mechaniki');
    expect(document.querySelector('.editor-addons__list')?.getAttribute('aria-label')).toBe('Mechaniki');
    const rows = [...document.querySelectorAll('.editor-addons__row')];
    expect(rows.map((row) => row.querySelector('b')?.textContent)).toEqual([
      'Oblężenie',
      'Dostawy uzbrojenia w czasie',
      'Bohaterowie',
      'Bez łupów po poległych',
      'Start bez wojska',
      'Tryb tej mapy',
    ]);
    expect(rows[0]?.querySelector('.editor-addons__state')?.textContent).toBe('zablokowane');
    expect(rows[0]?.querySelector('.editor-addons__state svg')).not.toBeNull();
    expect(rows[0]?.querySelector('.editor-addons__mark')?.getAttribute('data-on')).toBe('true');
    expect(document.querySelector('.editor-addon__title')?.textContent).toBe(words.kinds.siege.name);
    expect(input('guardBase').value).toBe('100');
    expect(input('launches.1.atSeconds').value).toBe('1:00:00');
  });

  it('walks the mechanics with the arrows once the keyboard put the focus there, each beside its form', async () => {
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

  it("shows a map's siege unchangeable under its note: no control enabled, and nothing typed or pressed edits it", async () => {
    const { model, history, words } = await open(siegeScript());
    const [siege, strings] = [siegeOf(model), model.main.strings];
    const form = shownForm();
    expect(form.querySelector('.editor-addon__locked')?.textContent).toBe(words.siege.frozen);
    // A pick's options stand in its list, which a disabled pick does not open.
    // „Pokaż na mapie” only looks, so it stays.
    const enabled = [
      ...form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
        'input, button:not([role="option"]):not(.editor-show-on-map)',
      ),
    ].filter((node) => !node.disabled && !isDisabled(node) && node.closest('[hidden]') === null);
    expect(enabled.map((node) => node.getAttribute('data-key') ?? node.className)).toEqual([]);
    expect(form.querySelectorAll('.editor-show-on-map:not([hidden])').length).toBeGreaterThan(0);
    click(switchOf());
    type('guardBase', '75');
    type('launches.0.atSeconds', '10:00');
    type('attackNotice.title', 'Nowy');
    click(control<HTMLButtonElement>('part.porters'));
    expect(siegeOf(model)).toBe(siege);
    expect(model.main.strings).toBe(strings);
    expect(history.nextUndo).toBeNull();
    expect(notes()).toEqual([]);
  });

  it('keeps a map without a siege from switching one on, its form only the note', async () => {
    const { model, history, words } = await open(rulesScript());
    expect(switchOf().getAttribute('aria-checked')).toBe('false');
    expect(isDisabled(switchOf())).toBe(true);
    click(switchOf());
    expect(siegeOf(model)).toBeUndefined();
    expect(history.nextUndo).toBeNull();
    expect(shownForm().querySelector('.editor-addon__locked')?.textContent).toBe(words.siege.frozen);
    expect(shownForm().querySelectorAll('input')).toHaveLength(0);
  });

  it('follows the siege as another stage or an undo changes it, and stops at dispose', async () => {
    const { model, history, stage } = await open(siegeScript());
    const field = input('guardBase');
    commitScriptEdit(model, history, setSiegeNumber(model.main.script, 'guardBase', 120));
    expect(field.value).toBe('120');
    stage.dispose();
    commitScriptEdit(model, history, setSiegeNumber(model.main.script, 'guardBase', 130));
    expect(field.value).toBe('120');
  });

  it('keeps the values of a schedule switched off for the session, says so, and writes them when it is on again', async () => {
    const { model, words, toasts } = await open(modulesScript(), GEAR);
    type('steps.1.grants.0.chancePct', '75');
    click(switchOf());
    expect(model.main.script.modules.gearSchedule).toBeUndefined();
    expect(toasts).toEqual([formatMessage(words.form.offToast, { name: words.kinds.gearSchedule.name })]);
    expect(input('steps.1.grants.0.chancePct').value).toBe('75');
    click(switchOf());
    expect(model.main.script.modules.gearSchedule?.steps[1]?.grants[0]?.chancePct).toBe(75);
  });

  it('says it cut a value to its bound and what form it reads', async () => {
    const { model, words } = await open(modulesScript(), GEAR);
    type('steps.1.grants.0.chancePct', '9999');
    expect(model.main.script.modules.gearSchedule?.steps[1]?.grants[0]?.chancePct).toBe(100);
    expect(notes()).toEqual([formatMessage(words.form.input.clamped, { value: '100' })]);
    type('steps.1.grants.0.chancePct', '12, 40');
    expect(input('steps.1.grants.0.chancePct').value).toBe('100');
    expect(notes()).toEqual([words.form.input.number]);
  });

  it('keeps a note through the leave that said it, and lets it go when the author leaves the field again', async () => {
    const { words } = await open(modulesScript(), GEAR);
    const field = input('steps.1.grants.0.chancePct');
    field.focus();
    type('steps.1.grants.0.chancePct', '9999');
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(notes()).toEqual([formatMessage(words.form.input.clamped, { value: '100' })]);
    await settle();
    field.focus();
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    expect(notes()).toEqual([]);
  });

  it('puts back what the map holds on the first Esc and leaves the field for the form on the next', async () => {
    await open(modulesScript(), GEAR);
    const field = input('steps.1.grants.0.chancePct');
    field.focus();
    field.value = '20';
    const pressEsc = () =>
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    pressEsc();
    expect(field.value).toBe('50');
    expect(document.activeElement).toBe(field);
    pressEsc();
    expect(document.activeElement).toBe(shownForm());
  });

  it('keeps the bulk selection of the rule list when Esc leaves a field of the form', async () => {
    await open(modulesScript(), GEAR);
    const [rules] = tabs();
    if (rules === undefined) throw new Error('no Reguły tab');
    click(rules);
    const rows = [...document.querySelectorAll('.editor-rules__row')];
    for (const row of rows.slice(0, 2)) click(row, { ctrlKey: true });
    const picked = () => document.querySelectorAll('.editor-rules__row[data-picked]').length;
    expect(picked()).toBe(2);
    const addons = tabs().at(-1);
    if (addons !== undefined) click(addons);
    input('steps.1.grants.0.chancePct').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    click(rules);
    expect(picked()).toBe(2);
  });

  it('names the delivery whose time another would take, and shows again what the map holds', async () => {
    const { model, words } = await open(modulesScript(), GEAR);
    type('steps.0.atSeconds', '1:45:00');
    expect(notes()).toEqual([formatMessage(words.gearSchedule.refusals.sameTime, { n: 2, time: '1:45:00' })]);
    expect(input('steps.0.atSeconds').value).toBe('1:00:00');
    expect(model.main.script.modules.gearSchedule?.steps.map((step) => step.atSeconds)).toEqual([3600, 6300]);
  });

  it('warns while a written notice title is emptied, before it goes', async () => {
    const { words } = await open(modulesScript(), GEAR);
    const title = input('steps.0.notice.title');
    title.value = '';
    title.dispatchEvent(new Event('input'));
    expect(notes()).toEqual([words.form.notice.emptied]);
  });
});

describe('the Mechaniki tab of a sub-map', () => {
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
