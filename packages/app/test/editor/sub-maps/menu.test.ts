// @vitest-environment jsdom

import type { SubMapId } from '@open-northland/data';
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { renameSubMap } from '@open-northland/editor/sub-maps';
import { afterEach, describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import { createMapsMenu } from '../../../src/editor/sub-maps/menu.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

const REMOVE = { name: { key: 'rules.steps.deleteSubMap', params: {} }, stage: 'rules' } as const;

afterEach(() => document.body.replaceChildren());

async function menuOf(shown: SubMapId | null, full = false) {
  const words = await loadEditorMessages('pol');
  const model = openMapModel(openedFixture().map);
  const history = createHistory();
  const frame = document.createElement('div');
  const anchor = document.createElement('button');
  frame.append(anchor);
  document.body.append(frame);
  const asked: string[] = [];
  const menu = createMapsMenu(frame, anchor, {
    words,
    model,
    shown,
    choose: (subMap) => asked.push(`show ${subMap ?? 'main'}`),
    actions: {
      addRefusal: () => (full ? 'pełna' : null),
      add: () => asked.push('add'),
      rename: (id, typed) => (renameSubMap(model, history, id, typed) === null ? null : 'odrzucona'),
      remove: (id) => asked.push(`remove ${id}`),
    },
  });
  const { body } = menu.popover;
  const find = <Found extends Element>(selector: string): Found => {
    const found = body.querySelector<Found>(selector);
    if (found === null) throw new Error(`no ${selector}`);
    return found;
  };
  const label = () => anchor.querySelector('.editor-scope__label')?.textContent;
  const choices = () =>
    [...body.querySelectorAll<HTMLButtonElement>('.editor-scope__item')].map((each) => [
      ...[...each.children].map((part) => part.textContent),
      each.getAttribute('aria-current'),
    ]);
  const choice = (name: string): HTMLButtonElement => {
    const found = [...body.querySelectorAll<HTMLButtonElement>('.editor-scope__item')].find(
      (each) => each.firstElementChild?.textContent === name,
    );
    if (found === undefined) throw new Error(`no choice „${name}”`);
    return found;
  };
  const notes = () =>
    [...body.querySelectorAll<HTMLElement>('.editor-fieldnote:not([hidden])')].map(
      (each) => each.textContent,
    );
  const key = (target: Element, name: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  return { model, history, anchor, menu, asked, find, label, choices, choice, notes, key };
}

describe('the menu of the map`s maps', () => {
  it('stays on the bar for a map without sub-maps, naming the map shown and saying it has none', async () => {
    const { model, anchor, label, find } = await menuOf(SUB_MAP);
    expect([anchor.hidden, label()]).toEqual([false, 'Jaskinia']);
    const none = find<HTMLElement>('.editor-note');
    expect(none.hidden).toBe(true);
    const step = model.removeSubMap({ ...model.meta, subMaps: [] }, SUB_MAP, REMOVE);
    expect([anchor.hidden, none.hidden, none.textContent]).toEqual([
      false,
      false,
      'Ta mapa nie ma map podrzędnych.',
    ]);
    step.revert();
    expect(none.hidden).toBe(true);
  });

  it('lists each map with its size and shows the one picked, nothing for the one shown', async () => {
    const { menu, asked, choices, choice } = await menuOf(null);
    menu.popover.toggle();
    expect(choices()).toEqual([
      ['Mapa główna', '3 x 2 pól', 'true'],
      ['Jaskinia', '3 x 2 pól', null],
    ]);
    choice('Jaskinia').click();
    expect([asked, menu.popover.open]).toEqual([[`show ${SUB_MAP}`], false]);
    menu.popover.toggle();
    choice('Mapa główna').click();
    expect([asked, menu.popover.open]).toEqual([[`show ${SUB_MAP}`], false]);
  });

  it('adds and deletes from the menu, closing it, and says beside „Dodaj” why the map takes no more', async () => {
    const { menu, asked, find } = await menuOf(null);
    menu.popover.toggle();
    find<HTMLButtonElement>('.editor-scope__add').click();
    menu.popover.toggle();
    find<HTMLButtonElement>('.editor-scope__remove').click();
    expect([asked, menu.popover.open]).toEqual([['add', `remove ${SUB_MAP}`], false]);

    document.body.replaceChildren();
    const full = await menuOf(null, true);
    full.menu.popover.toggle();
    full.find<HTMLButtonElement>('.editor-scope__add').click();
    expect([full.asked, full.notes(), full.menu.popover.open]).toEqual([[], ['pełna'], true]);
  });

  it('renames a sub-map from its pen: Enter writes the name, a refused one is said and stays, Esc leaves it', async () => {
    const { model, history, menu, find, label, notes, key } = await menuOf(SUB_MAP);
    const stored = () => model.meta.subMaps[0]?.title[model.meta.language];
    menu.popover.toggle();
    find<HTMLButtonElement>('.editor-scope__rename').click();
    const field = find<HTMLInputElement>('.editor-scope__field');
    expect([field.value, document.activeElement]).toEqual(['Jaskinia', field]);
    field.value = '  ';
    key(field, 'Enter');
    expect([stored(), notes(), document.activeElement]).toEqual(['Jaskinia', ['odrzucona'], field]);
    field.value = 'Grota';
    key(field, 'Enter');
    expect([stored(), label(), menu.popover.open]).toEqual(['Grota', 'Grota', true]);
    expect(document.activeElement).toBe(find('.editor-scope__rename'));
    expect(history.nextUndo?.name.key).toBe('texts.steps.subMapTitle');

    find<HTMLButtonElement>('.editor-scope__rename').click();
    field.value = 'Loch';
    key(field, 'Escape');
    expect([stored(), field.hidden, menu.popover.open, document.activeElement]).toEqual([
      'Grota',
      true,
      true,
      find('.editor-scope__rename'),
    ]);
  });

  it('writes the name as the keyboard leaves the field for another control, which the menu keeps', async () => {
    const { model, menu, find, choice } = await menuOf(null);
    menu.popover.toggle();
    find<HTMLButtonElement>('.editor-scope__rename').click();
    const field = find<HTMLInputElement>('.editor-scope__field');
    field.value = 'Grota';
    const main = choice('Mapa główna');
    main.focus();
    expect([model.meta.subMaps[0]?.title[model.meta.language], field.hidden]).toEqual(['Grota', true]);
    expect([menu.popover.open, main.isConnected, document.activeElement]).toEqual([true, true, main]);
  });
});
