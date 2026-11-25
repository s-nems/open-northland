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
    source: { format: 'jpeg', ...source },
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
  it('lists the files against the caps, and an upload enters as one step that says what it converted', async () => {
    const { model, history, toasts, answers } = await open();
    click(tabNamed('Pliki'));
    expect(names()).toEqual(['obraz 01234567', 'nagranie 11111111', 'nagranie 22222222']);
    expect(text('.editor-files__budget')).toContain('Plików: 3 z 512');
    answers.set('przelecz.jpg', Promise.resolve(picture(1024, 683, { width: 3000, height: 2000 })));
    drop(new File([new Uint8Array(10)], 'przelecz.jpg', { type: 'image/jpeg' }));
    await settled();
    expect(names()).toContain('przelecz.jpg');
    expect(toasts.at(-1)).toBe(
      'Obraz „przelecz.jpg” zmniejszono do 1024 × 683 px i zapisano jako PNG: 1 KiB.',
    );
    expect(history.nextUndo?.name.key).toBe('texts.steps.newFile');
    history.undo();
    await settled();
    expect(model.meta.assets).toHaveLength(3);
    expect(names()).not.toContain('przelecz.jpg');
  });

  it('shows a refusal with its reason until „Rozumiem”, adding nothing', async () => {
    const { model, answers } = await open();
    click(tabNamed('Pliki'));
    answers.set(
      'wstep.aiff',
      Promise.resolve({ kind: 'refused', refusal: { kind: 'unreadable', picture: false } }),
    );
    drop(new File([new Uint8Array(4)], 'wstep.aiff', { type: 'audio/aiff' }));
    await settled();
    const alert = document.querySelector<HTMLElement>('.editor-files__error');
    expect(alert?.hidden).toBe(false);
    expect(alert?.textContent).toContain(
      'Nie umiem odczytać pliku „wstep.aiff”. Zapisz go jako WAV, MP3 albo FLAC.',
    );
    expect(model.meta.assets).toHaveLength(3);
    click(buttonNamed('Rozumiem'));
    expect(alert?.hidden).toBe(true);
  });

  it('keeps a converting recording as a row without actions until its step lands', async () => {
    const { model, answers } = await open();
    click(tabNamed('Pliki'));
    let finish = (_: UploadOutcome) => {};
    answers.set('wstep.wav', new Promise((resolve) => (finish = resolve)));
    drop(new File([new Uint8Array(4096)], 'wstep.wav', { type: 'audio/wav' }));
    await settled();
    const pending = document.querySelector('.editor-files__row--pending');
    expect(pending?.textContent).toContain('Konwertuję nagranie…');
    expect(pending?.querySelectorAll('button')).toHaveLength(0);
    finish({ kind: 'converted', upload: { kind: 'recording', ogg: new Uint8Array(100) } });
    await settled();
    expect(document.querySelector('.editor-files__row--pending')).toBeNull();
    expect(model.meta.assets).toHaveLength(4);
    expect(text('.editor-files__row:last-child .editor-files__size')).toBe('1 KiBprzed konwersją 4 KiB');
  });

  it('asks before removing a file a page uses, removes an unused one at once, and offers „Usuń nieużywane”', async () => {
    const { model, answers } = await open();
    click(tabNamed('Pliki'));
    const row = (name: string) =>
      [...document.querySelectorAll('.editor-files__row')].find(
        (each) => each.querySelector('b')?.textContent === name,
      );
    const removeIn = (name: string) => {
      const found = [...(row(name)?.querySelectorAll('button') ?? [])].find(
        (each) => each.textContent === 'Usuń',
      );
      if (found === undefined) throw new Error(`no „Usuń” for ${name}`);
      click(found);
    };
    removeIn('obraz 01234567');
    expect(document.querySelector('dialog')?.textContent).toContain(
      'Używa go: odprawa „Wstęp”. Te miejsca zostaną puste.',
    );
    click(buttonNamed('Usuń plik'));
    await settled();
    expect(model.meta.assets.map((asset) => asset.id)).not.toContain(PICTURE);

    answers.set('a.jpg', Promise.resolve(picture(10, 10, { width: 10, height: 10 })));
    drop(new File([new Uint8Array(1)], 'a.jpg', { type: 'image/jpeg' }));
    await settled();
    expect(row('a.jpg')?.textContent).toContain('nieużywany');
    expect(text('.editor-files__unusedline')).toContain('1 plik nie jest nigdzie używany.');
    click(buttonNamed('Usuń nieużywane'));
    await settled();
    expect(names()).not.toContain('a.jpg');
  });
});

describe('the map picture slot', () => {
  it('uploads a picture into the slot in one step, and a refused one opens „Pliki” on its reason', async () => {
    const { model, history, answers } = await open();
    const input = document.querySelector<HTMLInputElement>('.editor-files__slot input[type="file"]');
    if (input === null) throw new Error('no slot input');
    const choose = (file: File) => {
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    answers.set('mapa.png', Promise.resolve(picture(300, 200, { width: 300, height: 200 })));
    choose(new File([new Uint8Array(1)], 'mapa.png', { type: 'image/png' }));
    await settled();
    expect(model.meta.picture).toBeDefined();
    expect(history.nextUndo?.name.key).toBe('texts.steps.mapPicture');
    expect(document.querySelector('.editor-texts__cardpicture')?.getAttribute('src')).toBe('blob:picture');

    answers.set(
      'ogromny.png',
      Promise.resolve({
        kind: 'refused',
        refusal: { kind: 'pixels', width: 9000, height: 9000, max: 64_000_000 },
      }),
    );
    choose(new File([new Uint8Array(1)], 'ogromny.png', { type: 'image/png' }));
    await settled();
    expect(tabNamed('Pliki').getAttribute('aria-selected')).toBe('true');
    expect(text('.editor-files__error')).toContain('Obraz „ogromny.png” ma 9000 × 9000 px');
  });
});
