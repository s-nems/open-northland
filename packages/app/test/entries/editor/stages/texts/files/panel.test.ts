// @vitest-environment jsdom

import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { textsFixture } from '../../../../../../../editor/test/fixtures/texts.js';
import { createTextsStage } from '../../../../../../src/entries/editor/stages/texts/stage.js';
import type { UploadConverter, UploadOutcome } from '../../../../../../src/entries/editor/uploads/convert.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';
import { buttonNamed, click, stubRulesLayout } from '../../../../../support/rules-stage.js';

/** The texts fixture's picture on page „Wstęp”. */
const PICTURE = '0123456789abcdef';

/** A converter that answers each upload by its file's name, as the test sets it. */
function fakeUploads() {
  const answers = new Map<string, Promise<UploadOutcome>>();
  const converter: UploadConverter = {
    convert: (file) => answers.get(file.name) ?? Promise.reject(new Error(`no answer for ${file.name}`)),
    dispose: () => {},
  };
  return { answers, converter };
}

const picture = (
  width: number,
  height: number,
  source: { width: number; height: number },
): UploadOutcome => ({
  kind: 'converted',
  upload: {
    kind: 'picture',
    png: new Uint8Array([width, height, 1]),
    width,
    height,
    source,
  },
});

interface Opened {
  readonly model: MapModel;
  readonly history: History;
  readonly toasts: string[];
  readonly answers: Map<string, Promise<UploadOutcome>>;
}

async function open(): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const model = openMapModel(textsFixture().map);
  const history = createHistory();
  const toasts: string[] = [];
  const { answers, converter } = fakeUploads();
  const stage = createTextsStage({
    words,
    model,
    history,
    frame: () => document.body,
    scale: () => 1,
    openRule: () => {},
    toast: (text) => toasts.push(text),
    uploads: converter,
  });
  document.body.append(stage.element);
  return { model, history, toasts, answers };
}

const tabNamed = (name: string) => {
  const found = [...document.querySelectorAll('.on-tab')].find((tab) => tab.textContent?.startsWith(name));
  if (found === undefined) throw new Error(`no tab ${name}`);
  return found;
};
/** Drops `files` on the drop area of „Pliki”. */
function drop(...files: File[]): void {
  const area = document.querySelector('.editor-files__drop');
  if (area === null) throw new Error('no drop area');
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { files } });
  area.dispatchEvent(event);
}
const names = () =>
  [...document.querySelectorAll('.editor-files__row')].map((row) => row.querySelector('b')?.textContent);
/** The row of the file shown as `name`. */
const row = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.editor-files__row')].find(
    (each) => each.querySelector('b')?.textContent === name,
  );
/** The button `label` of the row of `name`. */
const rowButton = (name: string, label: string) => {
  const found = [...(row(name)?.querySelectorAll('button') ?? [])].find((each) => each.textContent === label);
  if (found === undefined) throw new Error(`no „${label}” for ${name}`);
  return found;
};
/** Picks `file` in the hidden file input `selector`. */
const choose = (selector: string, file: File) => {
  const input = document.querySelector<HTMLInputElement>(selector);
  if (input === null) throw new Error(`no input ${selector}`);
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
};
const recording = (bytes: number): UploadOutcome => ({
  kind: 'converted',
  upload: { kind: 'recording', ogg: new Uint8Array(bytes).fill(bytes % 251) },
});
/** An answer the test settles when it likes. */
function later() {
  let settle = (_: UploadOutcome) => {};
  const answer = new Promise<UploadOutcome>((resolve) => {
    settle = resolve;
  });
  return { answer, settle };
}
const text = (selector: string) => document.querySelector(selector)?.textContent;
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  stubRulesLayout();
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:picture', revokeObjectURL: () => {} }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('the „Pliki” tab', () => {
  it('enters a batch in the order it was picked, lists each refusal by name and ends with one toast', async () => {
    const { model, history, toasts, answers } = await open();
    click(tabNamed('Pliki'));
    expect(text('.editor-files__budget')).toContain('Plików: 3 z 512');
    const slow = later();
    answers.set('wioska.png', slow.answer);
    answers.set('wstep.wav', Promise.resolve(recording(40)));
    answers.set('zdjecie.jpg', Promise.resolve(picture(1024, 683, { width: 3000, height: 2000 })));
    answers.set(
      'notatki.txt',
      Promise.resolve({ kind: 'refused', refusal: { kind: 'unreadable', as: 'unknown' } }),
    );
    answers.set(
      'skan.tiff',
      Promise.resolve({ kind: 'refused', refusal: { kind: 'unreadable', as: 'picture' } }),
    );
    drop(
      new File([new Uint8Array(4)], 'wioska.png', { type: 'image/png' }),
      new File([new Uint8Array(4096)], 'wstep.wav', { type: 'audio/wav' }),
      new File([new Uint8Array(4)], 'zdjecie.jpg', { type: 'image/jpeg' }),
      new File([new Uint8Array(4)], 'notatki.txt', { type: 'text/plain' }),
      new File([new Uint8Array(4)], 'skan.tiff', { type: 'image/tiff' }),
    );
    await settled();
    expect(text('.editor-files__converting')).toContain('Konwertuję 5 plików…');
    // The first file converts last, yet enters first.
    slow.settle(picture(64, 64, { width: 64, height: 64 }));
    await settled();
    expect(names().slice(3)).toEqual(['wioska.png', 'wstep.wav', 'zdjecie.jpg']);
    expect(
      [...document.querySelectorAll('.editor-files__errorlist li')].map((item) => item.textContent),
    ).toEqual([
      'Nie umiem odczytać pliku „notatki.txt”. Edytor przyjmuje obrazy (PNG, JPG, GIF, BMP, WEBP) i nagrania (WAV, MP3, M4A, FLAC, OGG, OPUS, WEBM).',
      'Nie umiem odczytać pliku „skan.tiff”. Zapisz go jako PNG albo JPG.',
    ]);
    expect(toasts).toEqual(['Dodano 3 z 5 plików.']);
    expect(row('zdjecie.jpg')?.textContent).toContain('zmniejszony z 3000 × 2000 px');
    expect(row('wstep.wav')?.textContent).toContain('przed konwersją 4 KiB');
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.newFile', params: { name: 'zdjecie.jpg' } });
    const listed = document.querySelector<HTMLElement>('.editor-files__box > .editor-files__error');
    click(listed?.querySelector('button') ?? document.body);
    expect(listed?.hidden).toBe(true);
    expect(document.activeElement?.textContent).toBe('Dodaj plik');
    expect(model.meta.assets).toHaveLength(6);
  });

  it('keeps a converting recording as a row without actions, scrolled into view, until its step lands', async () => {
    const { model, answers } = await open();
    click(tabNamed('Pliki'));
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const slow = later();
    answers.set('wstep.wav', slow.answer);
    drop(new File([new Uint8Array(4096)], 'wstep.wav', { type: 'audio/wav' }));
    await settled();
    const pending = document.querySelector('.editor-files__row--pending');
    expect(pending?.textContent).toContain('Konwertuję nagranie…');
    expect(pending?.querySelectorAll('button')).toHaveLength(0);
    expect(scrolled).toHaveBeenCalled();
    slow.settle(recording(100));
    await settled();
    expect(document.querySelector('.editor-files__row--pending')).toBeNull();
    expect(model.meta.assets).toHaveLength(4);
  });

  it('replaces a file with one the map has, says so, and puts the keyboard on the row left', async () => {
    const { model, history, toasts, answers } = await open();
    click(tabNamed('Pliki'));
    answers.set('nowy.wav', Promise.resolve(recording(30)));
    drop(new File([new Uint8Array(4)], 'nowy.wav', { type: 'audio/wav' }));
    await settled();
    // A second upload of the same bytes replaces the Polish recording of page „Wstęp”.
    answers.set('kopia.wav', Promise.resolve(recording(30)));
    click(rowButton('nagranie 11111111', 'Zastąp'));
    choose(
      '.editor-files__drop input:not([multiple])',
      new File([new Uint8Array(4)], 'kopia.wav', { type: 'audio/wav' }),
    );
    expect(row('nagranie 11111111')?.textContent).toContain('Konwertuję nagranie…');
    await settled();
    expect(toasts.at(-1)).toBe(
      'Zastąpiono: miejsca pliku „nagranie 11111111” używają teraz pliku „nowy.wav”.',
    );
    expect(names()).not.toContain('nagranie 11111111');
    expect(document.activeElement).toBe(rowButton('nowy.wav', 'Zastąp'));
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.replaceFile',
      params: { name: 'nagranie 11111111' },
    });
    history.undo();
    expect(model.meta.assets.map((asset) => asset.id)).toContain('1111111111111111');
  });

  it('adds a replacement as a file of its own when the file it was for went meanwhile', async () => {
    const { model, answers } = await open();
    click(tabNamed('Pliki'));
    const slow = later();
    answers.set('nowy.wav', slow.answer);
    click(rowButton('nagranie 11111111', 'Zastąp'));
    choose(
      '.editor-files__drop input:not([multiple])',
      new File([new Uint8Array(4)], 'nowy.wav', { type: 'audio/wav' }),
    );
    model.setMeta(
      { ...model.meta, assets: model.meta.assets.filter((asset) => asset.id !== '1111111111111111') },
      [],
    );
    slow.settle(recording(30));
    await settled();
    expect(names()).toContain('nowy.wav');
    expect(document.querySelector('.editor-files__row--pending')).toBeNull();
  });

  it('asks before removing a file a page uses, moves the keyboard to the next row, and toasts „Usuń nieużywane”', async () => {
    const { model, toasts, answers } = await open();
    click(tabNamed('Pliki'));
    click(rowButton('obraz 01234567', 'Usuń'));
    expect(document.querySelector('dialog')?.textContent).toContain(
      'Używa go: odprawa „Wstęp”. Te miejsca zostaną puste.',
    );
    click(buttonNamed('Usuń plik'));
    await settled();
    expect(model.meta.assets.map((asset) => asset.id)).not.toContain(PICTURE);
    expect(document.activeElement).toBe(rowButton('nagranie 11111111', 'Usuń'));

    answers.set('a.jpg', Promise.resolve(picture(10, 10, { width: 10, height: 10 })));
    drop(new File([new Uint8Array(1)], 'a.jpg', { type: 'image/jpeg' }));
    await settled();
    expect(row('a.jpg')?.textContent).toContain('nieużywany');
    click(buttonNamed('Usuń nieużywane'));
    await settled();
    expect(names()).not.toContain('a.jpg');
    expect(toasts.at(-1)).toBe('Usunięto 1 nieużywany plik.');
  });

  it('offers no preview or playing of a file whose bytes the session lacks, and says why', async () => {
    await open();
    click(tabNamed('Pliki'));
    const look = rowButton('obraz 01234567', 'Podgląd');
    expect(look.getAttribute('aria-disabled')).toBe('true');
    expect(look.dataset.tip).toBe('Tego pliku nie ma w edytorze, więc nie da się go obejrzeć ani odsłuchać.');
  });
});

describe('the map picture slot', () => {
  it('uploads a picture into the slot in one step, names the picture it leaves unused, and refuses beside itself', async () => {
    const { model, history, toasts, answers } = await open();
    const slot = '.editor-files__slot input[type="file"]';
    answers.set('mapa.png', Promise.resolve(picture(300, 200, { width: 300, height: 200 })));
    choose(slot, new File([new Uint8Array(1)], 'mapa.png', { type: 'image/png' }));
    await settled();
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.mapPicture', params: { name: 'mapa.png' } });
    expect(document.querySelector('.editor-texts__cardpicture')?.getAttribute('src')).toBe('blob:picture');
    answers.set('druga.png', Promise.resolve(picture(200, 200, { width: 200, height: 200 })));
    choose(slot, new File([new Uint8Array(1)], 'druga.png', { type: 'image/png' }));
    await settled();
    expect(toasts.at(-1)).toBe(
      'Obraz „druga.png” zapisano jako PNG: 1 KiB. Poprzedni obraz mapy „mapa.png” zostaje w zakładce Pliki jako nieużywany.',
    );

    answers.set('lektor.wav', Promise.resolve(recording(20)));
    choose(slot, new File([new Uint8Array(1)], 'lektor.wav', { type: 'audio/wav' }));
    await settled();
    expect(tabNamed('Mapa').getAttribute('aria-selected')).toBe('true');
    expect(text('.editor-files__slotbox .editor-files__error')).toContain(
      'Plik „lektor.wav” to nie obraz, a tu pasuje tylko obraz.',
    );
    expect(document.activeElement?.textContent).toBe('Rozumiem');
    expect(model.meta.picture).toBeDefined();
  });
});
