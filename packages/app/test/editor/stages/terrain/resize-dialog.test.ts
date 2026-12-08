// @vitest-environment jsdom
import { createHistory } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import { groundRules } from '@open-northland/editor/terrain';
import * as mapFormat from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
  uniformGround,
} from '../../../../../editor/test/support/ground.js';
import { openResizeDialog } from '../../../../src/editor/stages/terrain/resize-dialog.js';
import { loadEditorMessages } from '../../../../src/i18n/editor/index.js';
import { stubRulesLayout } from '../../support/rules-stage.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);

/** A cap on the map's documents in place of the game's, a quarter MiB: a map of 70 x 64 cells fits
 *  under it, one of 200 x 200 does not. */
const CAP = 256 * 1024;

const dialog = () => document.querySelector<HTMLDialogElement>('dialog');
const primary = () => document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
const fields = () => [...document.querySelectorAll<HTMLInputElement>('dialog .editor-resize__number')];
const notes = () =>
  [...document.querySelectorAll<HTMLElement>('dialog .editor-fieldnote')]
    .filter((note) => !note.hidden)
    .map((note) => note.textContent);
const listed = () =>
  [...document.querySelectorAll<HTMLElement>('dialog .editor-dialog__list li')].map(
    (item) => item.textContent,
  );
const checked = () => document.querySelector<HTMLElement>('dialog [aria-checked="true"]')?.dataset.anchor;

function type(at: number, text: string): void {
  const field = fields()[at];
  if (field === undefined) throw new Error(`no field ${at}`);
  field.value = text;
  field.dispatchEvent(new Event('input'));
}

function key(target: Element | null, name: string): void {
  target?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
}

async function opened(width = 70, height = 64) {
  const words = await loadEditorMessages('pol');
  const { model } = openGround(uniformGround(width, height, 'meadow green', 'meadow 01'));
  const history = createHistory();
  const closed: string[] = [];
  const toasts: string[] = [];
  openResizeDialog({
    words,
    model,
    scope: model.main,
    history,
    rules: RULES,
    categoryOf: () => 'plants',
    isHeadquarters: () => false,
    scale: 1,
    toast: (text) => toasts.push(text),
    closed: () => closed.push('closed'),
  });
  return { model, history, closed, toasts, words };
}

const size = (model: MapModel) => [model.main.terrain.width, model.main.terrain.height];

beforeEach(stubRulesLayout);
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('„Zmień rozmiar mapy”', () => {
  it('opens on the width at the map’s size and holds its button while the size is the same', async () => {
    await opened();
    expect([fields().map((field) => field.value), document.activeElement]).toEqual([
      ['70', '64'],
      fields()[0],
    ]);
    expect(primary()?.getAttribute('aria-disabled')).toBe('true');
    expect(dialog()?.textContent).toContain('Rozmiar bez zmian.');
  });

  it('refuses a side below the least, above the most or not whole on the field’s line, and holds the button', async () => {
    const { model, closed } = await opened();
    type(0, '59');
    type(1, '80,5');
    expect(notes()).toEqual([
      'Mapa ma co najmniej 60 pól na bok.',
      'Wpisz całą liczbę pól, na przykład 250.',
    ]);
    primary()?.click();
    expect([size(model), closed]).toEqual([[70, 64], []]);
    type(0, '1501');
    type(1, '64');
    expect(notes()).toEqual(['Mapa ma najwyżej 1500 pól na bok.']);
  });

  it('says a map at the largest size can only shrink', async () => {
    await opened(1500, 60);
    type(0, '1600');
    expect(notes()).toEqual(['Mapa ma już największy rozmiar, 1500 pól na bok: może tylko zmaleć.']);
  });

  it('says what each side gains, takes Enter in a field as the field’s value, and grows as one undo step', async () => {
    const { model, history, closed } = await opened();
    type(0, '81');
    key(fields()[0] ?? null, 'Enter');
    expect([closed, primary()?.textContent]).toEqual([[], 'Zmień rozmiar']);
    expect(dialog()?.textContent).toContain('Dochodzi: 5 kolumn z lewej, 6 kolumn z prawej.');
    expect(dialog()?.textContent).toContain('Nowe pola dostają podłoże');
    primary()?.click();
    expect(size(model)).toEqual([81, 64]);
    expect(history.nextUndo?.name).toEqual({
      key: 'terrain.steps.resize',
      params: { width: 81, height: 64 },
    });
    expect(closed).toEqual(['closed']);
  });

  it('says why a size past what the game loads was not taken, once the dialog closed', async () => {
    vi.spyOn(mapFormat, 'MAX_MAP_DOCUMENT_BYTES', 'get').mockReturnValue(CAP);
    const { model, history, closed, toasts } = await opened();
    type(0, '200');
    type(1, '200');
    primary()?.click();
    expect([size(model), history.nextUndo, closed]).toEqual([[70, 64], null, ['closed']]);
    expect(toasts).toEqual([
      'Rozmiaru nie zmieniono: mapa byłaby za duża, żeby gra ją wczytała (ponad 0,3 MiB). Wybierz mniejszy rozmiar albo usuń mapę podrzędną.',
    ]);
  });

  it('walks the side picker with the arrows and says the odd row the top cannot take', async () => {
    await opened();
    key(document.querySelector('dialog .editor-resize__anchors'), 'ArrowDown');
    expect(checked()).toBe('s');
    key(document.querySelector('dialog .editor-resize__anchors'), 'End');
    expect(checked()).toBe('se');
    type(1, '65');
    expect(dialog()?.textContent).toContain('U góry wiersze dochodzą i ubywają parami');
    expect(dialog()?.textContent).toContain('Dochodzi: 1 wiersz u dołu.');
  });

  it('lists what a crop cuts off, marks its button, and takes no Enter for it', async () => {
    const { model, closed } = await opened();
    // The fixture's people stand on nodes (1, 1) and (4, 2), cut off by a crop that keeps the east side.
    key(document.querySelector('dialog .editor-resize__anchors'), 'ArrowRight');
    type(0, '60');
    expect(listed()).toEqual(['osoby: 2']);
    expect([primary()?.textContent, primary()?.classList.contains('editor-danger')]).toEqual([
      'Utnij i usuń',
      true,
    ]);
    key(dialog()?.querySelector('.editor-dialog__window') ?? null, 'Enter');
    expect([closed, size(model)]).toEqual([[], [70, 64]]);
    expect(dialog()?.textContent).toContain('kliknij „Utnij i usuń”');
    primary()?.click();
    expect([size(model), model.main.script.units]).toEqual([[60, 64], []]);
  });

  it('closes when the map changes under it', async () => {
    const { model, closed } = await opened();
    model.setDocument(null, 'script', { ...model.main.script }, ['rules']);
    expect(closed).toEqual(['closed']);
  });
});
