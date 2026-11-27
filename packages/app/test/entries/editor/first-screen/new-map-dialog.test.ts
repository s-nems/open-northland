// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openNewMapDialog } from '../../../../src/entries/editor/first-screen/new-map-dialog.js';
import type { NewMapRequest } from '../../../../src/entries/editor/first-screen/request.js';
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
afterEach(() => {
  document.body.replaceChildren();
});

const tile = (choice: string): HTMLButtonElement => {
  const found = document.querySelector<HTMLButtonElement>(`.editor-first__tile[data-choice="${choice}"]`);
  if (found === null) throw new Error(`no tile ${choice}`);
  return found;
};
const primary = (): HTMLButtonElement => {
  const found = document.querySelector<HTMLButtonElement>('.editor-dialog__foot .on-button--primary');
  if (found === null) throw new Error('no primary button');
  return found;
};
const type = (input: HTMLInputElement, value: string): void => {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

function open(): NewMapRequest[] {
  const created: NewMapRequest[] = [];
  openNewMapDialog({
    words,
    scale: 1,
    swatches: Promise.resolve(new Map()),
    create: (request) => created.push(request),
    closed: () => undefined,
  });
  return created;
}

describe('„Nowa mapa”', () => {
  it('starts on a skirmish of the default size and ground, and creates it under the name typed', () => {
    const created = open();
    expect(
      ['skirmish', 'medium', 'meadow green'].map((each) => tile(each).getAttribute('aria-checked')),
    ).toEqual(['true', 'true', 'true']);
    const name = document.querySelector<HTMLInputElement>('.editor-first__nameinput');
    if (name === null) throw new Error('no name field');
    expect(document.activeElement).toBe(name);
    name.value = 'Wyspy';
    tile('scenario').click();
    primary().click();
    expect(created).toEqual([
      { kind: 'scenario', size: { width: 250, height: 250 }, ground: 'meadow green', name: 'Wyspy' },
    ]);
  });

  it('walks a row with the arrows, one tab stop each', () => {
    open();
    tile('medium').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(tile('large').getAttribute('aria-checked')).toBe('true');
    expect([tile('medium').tabIndex, tile('large').tabIndex]).toEqual([-1, 0]);
    expect(document.activeElement).toBe(tile('large'));
  });

  it('says beside its field why a side is refused and holds „Utwórz mapę” until it is taken', () => {
    const created = open();
    tile('custom').click();
    const [width, height] = document.querySelectorAll<HTMLInputElement>('.editor-first__side input');
    if (width === undefined || height === undefined) throw new Error('no side fields');
    type(width, '1200');
    const notes = [...document.querySelectorAll<HTMLElement>('.editor-first__custom .editor-fieldnote')];
    expect(notes.filter((note) => !note.hidden).map((note) => note.textContent)).toEqual([
      'Mapa ma najwyżej 1000 pól na bok.',
    ]);
    expect(primary().getAttribute('aria-disabled')).toBe('true');
    primary().click();
    expect(created).toEqual([]);
    type(width, '1000');
    type(height, '64');
    expect(notes.every((note) => note.hidden)).toBe(true);
    primary().click();
    expect(created).toEqual([
      { kind: 'skirmish', size: { width: 1000, height: 64 }, ground: 'meadow green', name: '' },
    ]);
  });
});
