// @vitest-environment jsdom
import { PICTURE_LEGEND } from '@open-northland/editor/terrain';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { openNewMapDialog } from '../../../../src/entries/editor/first-screen/new-map-dialog.js';
import { templatePcx } from '../../../../src/entries/editor/first-screen/picture/draw.js';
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
  vi.restoreAllMocks();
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
    picture: { legend: PICTURE_LEGEND, swatches: () => Promise.resolve(new Map()) },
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

  it('takes a picture in place of the size and the ground, names the map after its file and creates it', async () => {
    // jsdom draws nothing: the previews stay blank canvases.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const created = open();
    tile('picture').click();
    const plain = document.querySelector<HTMLElement>('.editor-first__plain');
    expect(plain?.hidden).toBe(true);
    expect(primary().getAttribute('aria-disabled')).toBe('true');
    const input = document.querySelector<HTMLInputElement>('.editor-picture input[type="file"]');
    if (input === null) throw new Error('no file chooser');
    const choose = (file: File): void => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    const problem = () => document.querySelector<HTMLElement>('.editor-picture__problem');
    choose(new File([Uint8Array.from([0xff, 0xd8, 0xff])], 'photo.jpg'));
    await vi.waitFor(() => expect(problem()?.hidden).toBe(false));
    expect(problem()?.textContent).toBe('To nie jest obraz PCX ani PNG.');
    expect(primary().getAttribute('aria-disabled')).toBe('true');
    choose(new File([templatePcx(PICTURE_LEGEND, 'sand 2x2', 64)], 'Wyspa.pcx'));
    await vi.waitFor(() => expect(primary().getAttribute('aria-disabled')).toBeNull());
    expect(problem()?.hidden).toBe(true);
    expect(document.querySelector<HTMLInputElement>('.editor-first__nameinput')?.value).toBe('Wyspa');
    primary().click();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      kind: 'skirmish',
      size: { width: 64, height: 64 },
      name: 'Wyspa',
      picture: { size: { width: 64, height: 64 }, names: ['sand 2x2'] },
    });
  });
});
