// @vitest-environment jsdom
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { groundRules } from '@open-northland/editor/terrain';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../../../../editor/test/support/ground.js';
import type { ShellNotice } from '../../../../src/entries/editor/shell/navigation/landing.js';
import type { ToastAction } from '../../../../src/entries/editor/shell/toast.js';
import { createSubMapActions } from '../../../../src/entries/editor/sub-maps/actions.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/editor/index.js';

let words: EditorMessages;
beforeAll(async () => {
  words = await loadEditorMessages('pol');
});
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => document.body.replaceChildren());

function opened(shown: typeof SUB_MAP | null = null) {
  const model = openMapModel(openedFixture().map);
  const history = createHistory();
  const toasts: string[] = [];
  const shows: [string | null, ShellNotice | null][] = [];
  const actions = createSubMapActions({
    words,
    model,
    history,
    rules: groundRules(GROUND_VIEW, GROUND_TRANSITIONS),
    swatches: Promise.resolve(new Map()),
    scale: () => 1,
    shown,
    show: (subMap, notice) => shows.push([subMap, notice]),
    toast: (text, actions = []) => {
      const labels = (Array.isArray(actions) ? actions : [actions]).map(
        (action: ToastAction) => action.label,
      );
      toasts.push([text, ...labels].join(' | '));
    },
    undo: () => history.undo(),
    showUnfilled: () => undefined,
    keyboardBack: () => undefined,
  });
  return { model, history, toasts, shows, actions };
}

const dialogText = (): string => document.querySelector('dialog[open]')?.textContent ?? '';
const primary = (): HTMLButtonElement => {
  const found = document.querySelector<HTMLButtonElement>('dialog[open] .on-button--primary');
  if (found === null) throw new Error('no dialog open');
  return found;
};

describe('adding a sub-map', () => {
  it('asks its size, ground and name, refuses a name another sub-map carries, and shows the new one', () => {
    const { model, actions, shows } = opened();
    actions.add();
    const name = document.querySelector<HTMLInputElement>('dialog[open] .editor-first__nameinput');
    if (name === null) throw new Error('no name field');
    expect(name.value).toBe('Mapa podrzędna 2');
    name.value = 'Jaskinia';
    name.dispatchEvent(new Event('input'));
    expect(dialogText()).toContain('Tę nazwę nosi już mapa podrzędna 1.');
    expect(primary().getAttribute('aria-disabled')).toBe('true');
    primary().click();
    expect(model.meta.subMaps).toHaveLength(1);

    name.value = 'Wieża';
    name.dispatchEvent(new Event('input'));
    primary().click();
    expect(model.meta.subMaps.map(({ id, title }) => [id, title.pol])).toEqual([
      [SUB_MAP, 'Jaskinia'],
      ['s2', 'Wieża'],
    ]);
    expect(model.subMaps.get('s2')?.terrain.width).toBe(250);
    expect(shows).toEqual([['s2', { text: 'Dodano mapę podrzędną „Wieża”.', undo: true }]]);
    expect(actions.dialogOpen()).toBe(false);
  });

  it('says why a map at the format count takes no further sub-map, and opens no dialog', () => {
    const { model, actions } = opened();
    const full = Array.from({ length: 256 }, (_, at) => ({
      id: `s${at + 1}` as const,
      title: { pol: `M${at}` },
    }));
    model.setMeta({ ...model.meta, subMaps: full }, ['texts']);
    expect(actions.addRefusal()).toBe('Mapa ma już 256 map podrzędnych, najwięcej, ile mieści.');
    actions.add();
    expect(actions.dialogOpen()).toBe(false);
  });
});

describe('deleting a sub-map', () => {
  it('names what goes, deletes it on the answer as one step, and offers to undo it', () => {
    const { model, actions, toasts, history } = opened();
    actions.remove(SUB_MAP);
    expect(dialogText()).toContain('Usunąć mapę podrzędną „Jaskinia”?');
    expect(dialogText()).toContain('Zniknie jej teren 3 x 2 pól ze wszystkim, co na nim stoi.');
    expect(dialogText()).toContain('Znikną też: 1 strona odprawy, 1 tekst.');
    primary().click();
    expect(model.subMaps.size).toBe(0);
    expect(toasts).toEqual(['Usunięto mapę podrzędną „Jaskinia”. | Cofnij']);
    history.undo();
    expect(model.subMaps.has(SUB_MAP)).toBe(true);
  });

  it('shows the main map once the sub-map shown is deleted, which says so with „Cofnij”', () => {
    const { model, actions, toasts, shows } = opened(SUB_MAP);
    actions.remove(SUB_MAP);
    primary().click();
    expect(model.subMaps.size).toBe(0);
    expect([toasts, shows]).toEqual([
      [],
      [[null, { text: 'Usunięto mapę podrzędną „Jaskinia”.', undo: true }]],
    ]);
  });
});
