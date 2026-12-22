// @vitest-environment jsdom

import {
  type EnvelopeMeasure,
  type EnvelopeWriter,
  IN_THREAD_ENVELOPES,
} from '@open-northland/content/transfer/index';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { assetIdOf, type RecordingProfile, ScriptDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noise } from '../../../../../content/test/support/noise.js';
import { textsFixture } from '../../../../../editor/test/fixtures/texts.js';
import type { ToastAction } from '../../../../src/controls/toast.js';
import { type EditorMessages, loadEditorMessages } from '../../../../src/i18n/index.js';
import { createRoomSize } from '../../../../src/stages/texts/files/room-size.js';
import { createTextsStage, type TextsStage } from '../../../../src/stages/texts/stage.js';
import type { UploadOutcome } from '../../../../src/uploads/convert.js';
import { createFilmJobs } from '../../../../src/uploads/film/jobs.js';
import { stubObjectUrls, testSoundPlayer } from '../../../support/game-sounds.js';
import { buttonNamed, click, stubRulesLayout } from '../../../support/rules-stage.js';
import {
  choose as chooseFile,
  fakeUploads,
  later,
  NO_FILMS,
  picture,
  recording,
  stepName,
} from '../../../support/texts-stage.js';

/** The texts fixture's picture on page „Wstęp”. */
const PICTURE = '0123456789abcdef';

interface Opened {
  readonly model: MapModel;
  readonly history: History;
  readonly toasts: string[];
  /** Press the action of the last toast. */
  readonly pressToast: () => void;
  readonly answers: Map<string, Promise<UploadOutcome>>;
  readonly profiles: ReadonlyMap<string, RecordingProfile | undefined>;
  readonly stage: TextsStage;
  readonly words: EditorMessages;
  /** Each question the stage asked to show in Reguły. */
  readonly questions: readonly { readonly subMap: string | null; readonly question: string }[];
}

/** Bytes standing in for the fixture's files, which the session holds when a test asks. */
const HELD_FILES = new Map([
  [PICTURE, { type: 'image/png' as const, bytes: new Uint8Array([1, 2, 3]) }],
  ['1111111111111111', { type: 'audio/ogg' as const, bytes: new Uint8Array([4, 5]) }],
  ['2222222222222222', { type: 'audio/ogg' as const, bytes: new Uint8Array([6, 7]) }],
]);
const MIB = 1024 * 1024;

async function open(held = false, envelopes: EnvelopeWriter = IN_THREAD_ENVELOPES): Promise<Opened> {
  const words = await loadEditorMessages('pol');
  const model = openMapModel(textsFixture().map, held ? HELD_FILES : undefined);
  const history = createHistory();
  const toasts: string[] = [];
  let toastAction: ToastAction | undefined;
  const questions: { subMap: string | null; question: string }[] = [];
  const { answers, converter, profiles } = fakeUploads();
  const stage = createTextsStage({
    words,
    model,
    scope: model.main,
    history,
    frame: () => document.body,
    scale: () => 1,
    openRule: () => {},
    arm: () => {},
    release: () => {},
    showNodes: () => {},
    openRuleIn: () => {},
    openQuestionIn: (subMap, question) => questions.push({ subMap, question }),
    openInRules: () => {},
    openPlayer: () => {},
    toast(text, action) {
      toasts.push(text);
      toastAction = action;
    },
    uploads: converter,
    films: createFilmJobs(NO_FILMS),
    filmPreview: { play: () => true, dispose: () => {} },
    room: createRoomSize(model, envelopes),
    sounds: testSoundPlayer(),
    maps: [],
  });
  document.body.append(stage.element);
  stage.opened();
  const pressToast = () => toastAction?.run();
  return { model, history, toasts, pressToast, answers, profiles, stage, words, questions };
}

const tabNamed = (name: string) => {
  const found = [...document.querySelectorAll('.on-tab')].find((tab) => tab.textContent?.startsWith(name));
  if (found === undefined) throw new Error(`no tab ${name}`);
  return found;
};
/** Drops `files` on the tab „Pliki”. */
function drop(...files: File[]): void {
  const area = document.querySelector('.editor-files');
  if (area === null) throw new Error('no files tab');
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { files, types: ['Files'] } });
  area.dispatchEvent(event);
}
const rowName = (each: Element): string => {
  const input = each.querySelector<HTMLInputElement>('.editor-files__nameinput');
  if (input !== null) return input.value || input.placeholder;
  return each.querySelector('b')?.textContent ?? '';
};
const names = () => [...document.querySelectorAll('.editor-files__row')].map(rowName);
/** The row of the file shown as `name`. */
const row = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.editor-files__row')].find((each) => rowName(each) === name);
/** The button `label` of the row of `name`, by its text or, an icon, by its name. */
const rowButton = (name: string, label: string) => {
  const found = [...(row(name)?.querySelectorAll('button') ?? [])].find(
    (each) => each.textContent === label || each.getAttribute('aria-label') === label,
  );
  if (found === undefined) throw new Error(`no „${label}” for ${name}`);
  return found;
};
/** Picks `file` in the hidden file input `selector`. */
const choose = (selector: string, file: File) =>
  chooseFile(document.querySelector<HTMLInputElement>(selector), file);
const text = (selector: string) => document.querySelector(selector)?.textContent;

let objectUrls: ReturnType<typeof stubObjectUrls>;
beforeEach(() => {
  stubRulesLayout();
  objectUrls = stubObjectUrls();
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
    expect(text('.editor-files__converting')).toContain('Konwertuję 5 plików…');
    // The first file converts last, yet enters first.
    slow.settle(picture(64, 64, { width: 64, height: 64 }));
    await vi.waitFor(() => expect(toasts).toEqual(['Dodano 3 z 5 plików.']));
    expect(names().slice(3)).toEqual(['wioska', 'wstep', 'zdjecie']);
    expect(
      [...document.querySelectorAll('.editor-files__errorlist li')].map((item) => item.textContent),
    ).toEqual([
      'Nie umiem odczytać pliku „notatki.txt”. Edytor przyjmuje obrazy (PNG, JPG, GIF, BMP, WEBP) i nagrania (WAV, MP3, M4A, FLAC, OGG, OPUS, WEBM).',
      'Nie umiem odczytać pliku „skan.tiff”. Zapisz go jako PNG albo JPG.',
    ]);
    expect(row('zdjecie')?.textContent).toContain('zmniejszony z 3000 × 2000 px');
    expect(row('wstep')?.textContent).toContain('przed konwersją 4 KiB');
    expect(history.nextUndo?.name).toEqual({ key: 'texts.steps.newFile', params: { name: 'zdjecie.jpg' } });
    const listed = document.querySelector<HTMLElement>('.editor-files__box > .editor-files__error');
    click(listed?.querySelector('button') ?? document.body);
    expect(listed?.hidden).toBe(true);
    expect(document.activeElement?.textContent).toBe('Dodaj plik');
    expect(model.meta.assets).toHaveLength(6);
  });

  it('converts a page voice’s replacement as a voice, whatever its source', async () => {
    const { answers, profiles } = await open();
    click(tabNamed('Pliki'));
    answers.set('stereo.wav', Promise.resolve(recording(30)));
    click(rowButton('Wstęp: nagranie (Polski)', 'Zastąp'));
    choose(
      '.editor-files__lead input:not([multiple])',
      new File([new Uint8Array(4)], 'stereo.wav', { type: 'audio/wav' }),
    );
    expect(profiles.get('stereo.wav')).toBe('voice');
  });

  it('replaces a file with one the map has, says so, and puts the keyboard on the row left', async () => {
    const { model, history, toasts, answers, stage } = await open();
    click(tabNamed('Pliki'));
    answers.set('nowy.wav', Promise.resolve(recording(30)));
    drop(new File([new Uint8Array(4)], 'nowy.wav', { type: 'audio/wav' }));
    await vi.waitFor(() => expect(names()).toContain('nowy'));
    // A second upload of the same bytes replaces the Polish recording of page „Wstęp”.
    answers.set('kopia.wav', Promise.resolve(recording(30)));
    click(rowButton('Wstęp: nagranie (Polski)', 'Zastąp'));
    choose(
      '.editor-files__lead input:not([multiple])',
      new File([new Uint8Array(4)], 'kopia.wav', { type: 'audio/wav' }),
    );
    expect(row('Wstęp: nagranie (Polski)')?.textContent).toContain('Konwertuję nagranie…');
    await vi.waitFor(() =>
      expect(toasts.at(-1)).toBe(
        'Zastąpiono: miejsca pliku „Wstęp: nagranie (Polski)” używają teraz pliku „nowy.wav”.',
      ),
    );
    // The file keeps its authored label (derived from its uploaded filename) instead of being renamed by its place.
    expect(names()).toContain('nowy');
    expect(row('nowy')?.querySelector('.editor-files__uploaded')?.textContent).toBe('nowy.wav');
    expect(document.activeElement).toBe(rowButton('nowy', 'Zastąp'));
    expect(history.nextUndo?.name).toEqual({
      key: 'texts.steps.replaceFile',
      params: { name: 'Wstęp: nagranie (Polski)' },
    });
    // The undo stays on „Pliki”, the keyboard on the row of the file that came back.
    click(tabNamed('Mapa'));
    stage.travelled(stepName(history.undo()));
    expect(model.meta.assets.map((asset) => asset.id)).toContain('1111111111111111');
    expect(tabNamed('Pliki').getAttribute('aria-selected')).toBe('true');
    expect((document.activeElement as HTMLElement | null)?.dataset.asset).toBe('1111111111111111');
  });

  it('adds a replacement as a file of its own when the file it was for went meanwhile', async () => {
    const { model, answers } = await open();
    click(tabNamed('Pliki'));
    const slow = later();
    answers.set('nowy.wav', slow.answer);
    click(rowButton('Wstęp: nagranie (Polski)', 'Zastąp'));
    choose(
      '.editor-files__lead input:not([multiple])',
      new File([new Uint8Array(4)], 'nowy.wav', { type: 'audio/wav' }),
    );
    model.setMeta(
      { ...model.meta, assets: model.meta.assets.filter((asset) => asset.id !== '1111111111111111') },
      [],
    );
    slow.settle(recording(30));
    await vi.waitFor(() => expect(names()).toContain('nowy'));
    expect(document.querySelector('.editor-files__row--pending')).toBeNull();
  });

  it('asks before removing a file a page uses, moves the keyboard to the next row and to none of its buttons, and toasts „Usuń nieużywane”', async () => {
    const { model, toasts, pressToast, answers } = await open();
    click(tabNamed('Pliki'));
    click(rowButton('Wstęp: obraz', 'Usuń'));
    expect(document.querySelector('dialog')?.textContent).toContain(
      'Używa go: odprawa „Wstęp”. Te miejsca zostaną puste.',
    );
    click(buttonNamed('Usuń plik'));
    expect(model.meta.assets.map((asset) => asset.id)).not.toContain(PICTURE);
    // The next row takes the keyboard itself, so a key held down removes no other file.
    expect(document.activeElement).toBe(row('Wstęp: nagranie (Polski)'));

    answers.set('a.jpg', Promise.resolve(picture(10, 10, { width: 10, height: 10 })));
    drop(new File([new Uint8Array(1)], 'a.jpg', { type: 'image/jpeg' }));
    await vi.waitFor(() => expect(row('a')?.textContent).toContain('nieużywany'));
    click(buttonNamed('Usuń nieużywane'));
    expect(names()).not.toContain('a');
    expect(toasts.at(-1)).toBe('Usunięto 1 nieużywany plik.');
    pressToast();
    await vi.waitFor(() => expect(names()).toContain('a'));
  });

  it('closes the question about a file once an upload lands under it, and removes the file when asked anew', async () => {
    const { model, answers } = await open();
    click(tabNamed('Pliki'));
    let land = (_: UploadOutcome): void => {};
    answers.set('a.jpg', new Promise((resolve) => (land = resolve)));
    drop(new File([new Uint8Array(1)], 'a.jpg', { type: 'image/jpeg' }));
    click(rowButton('Wstęp: obraz', 'Usuń'));
    expect(document.querySelector('dialog')).not.toBeNull();
    land(picture(10, 10, { width: 10, height: 10 }));
    await vi.waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    const listed = () => model.meta.assets.map((asset) => asset.id);
    expect([names().includes('a'), listed().includes(PICTURE)]).toEqual([true, true]);
    click(rowButton('Wstęp: obraz', 'Usuń'));
    click(buttonNamed('Usuń plik'));
    expect(listed()).not.toContain(PICTURE);
  });

  it('shows a picture that came into view just before the list was drawn again', async () => {
    let deliver = () => {};
    /** Keeps what came into view until its task, as a browser does: `takeRecords` takes it from there. */
    class Observer {
      private records: { readonly isIntersecting: boolean; readonly target: Element }[] = [];
      private readonly seen = new Set<Element>();
      constructor(callback: (records: readonly { isIntersecting: boolean; target: Element }[]) => void) {
        deliver = () => callback(this.takeRecords());
      }
      observe(target: Element): void {
        if (this.seen.has(target)) return;
        this.seen.add(target);
        this.records.push({ isIntersecting: true, target });
      }
      unobserve(target: Element): void {
        this.seen.delete(target);
      }
      disconnect(): void {}
      takeRecords() {
        return this.records.splice(0);
      }
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    const { answers } = await open(true);
    click(tabNamed('Pliki'));
    // An upload that starts draws the list with its row.
    answers.set('wstep.wav', later().answer);
    drop(new File(['x'], 'wstep.wav'));
    deliver();
    const thumb = document.querySelector<HTMLImageElement>(`tr[data-asset="${PICTURE}"] img`);
    expect(thumb?.getAttribute('src')).toMatch(/^blob:/);
  });

  it('says in the row that a file whose bytes the session lacks is missing, and offers no preview of it', async () => {
    await open();
    click(tabNamed('Pliki'));
    const look = rowButton('Wstęp: obraz', 'Podgląd');
    expect(look.getAttribute('aria-disabled')).toBe('true');
    expect(look.dataset.tip).toBe('Tego pliku nie ma w edytorze, więc nie da się go obejrzeć ani odsłuchać.');
    expect(row('Wstęp: obraz')?.querySelector('.editor-files__missing')?.textContent).toBe(
      'Plik nie wczytał się z mapy: zastąp go albo usuń.',
    );
  });

  it('measures the documents alone while a listed file is missing, and says so', async () => {
    // The bytes each finished measure came to.
    const measured: number[] = [];
    const { answers } = await open(false, {
      ...IN_THREAD_ENVELOPES,
      measure: async (mapId, documents, listing, files) => {
        const size = await IN_THREAD_ENVELOPES.measure(mapId, documents, listing, files);
        if (size !== null) measured.push(size.bytes);
        return size;
      },
    });
    click(tabNamed('Pliki'));
    const line = () => document.querySelector('[data-meter="room"]')?.querySelector('p')?.textContent;
    const note = () => document.querySelector('[data-meter="room"]')?.querySelector('.editor-note');
    await vi.waitFor(() => expect(line()).toMatch(/^Pokój: \d+ KiB z 32,0 MiB po kompresji$/));
    expect(note()?.textContent).toBe('Brakuje pliku „Wstęp: obraz”: pokój wyśle mapę bez obrazów i nagrań.');
    // The room would send no file, so a held recording of 1 MiB added beside the missing ones does not
    // count.
    answers.set(
      'lektor.ogg',
      Promise.resolve({ kind: 'converted', upload: { kind: 'recording', ogg: noise(MIB) } }),
    );
    drop(new File([new Uint8Array(4)], 'lektor.ogg', { type: 'audio/ogg' }));
    await vi.waitFor(() => expect(measured.length).toBeGreaterThan(1));
    expect(Math.max(...measured)).toBeLessThan(MIB);
  });

  it('measures every other file while only a film is missing, and names the held films that stay behind', async () => {
    const { model } = await open(true, {
      ...IN_THREAD_ENVELOPES,
      measure: async (mapId, documents, listing, files) => {
        const measure = await IN_THREAD_ENVELOPES.measure(mapId, documents, listing, files);
        // Every film stays behind, as when the other files fill the limit.
        const films = listing.filter((asset) => asset.type === 'video/webm').map((asset) => asset.id);
        return measure === null ? null : { ...measure, filmsLeftOut: films };
      },
    });
    const heldFilm = new Uint8Array([5, 6, 7]);
    const film = (id: string, label: string) =>
      ({ id, type: 'video/webm', bytes: 3, poster: PICTURE, label }) as const;
    model.setMeta(
      {
        ...model.meta,
        assets: [
          ...model.meta.assets,
          film(assetIdOf(heldFilm), 'Intro'),
          film('4444444444444444', 'Zgubiony'),
        ],
      },
      ['assets'],
    );
    model.assetFiles.put({ type: 'video/webm', bytes: heldFilm });
    click(tabNamed('Pliki'));
    const note = () =>
      document.querySelector('[data-meter="room"]')?.querySelector('.editor-note')?.textContent;
    await vi.waitFor(() => expect(note()).toContain('Nie zmieszczą się filmy: Intro.'));
    expect(note()).not.toContain('Zgubiony');
  });

  it('keeps the „Podgląd” a preview gives the keyboard back to when a measure lands while it is open', async () => {
    let land = (_: EnvelopeMeasure | null) => {};
    await open(true, {
      ...IN_THREAD_ENVELOPES,
      measure: () =>
        new Promise((resolve) => {
          land = resolve;
        }),
    });
    click(tabNamed('Pliki'));
    const line = () => document.querySelector('[data-meter="room"]')?.querySelector('p')?.textContent;
    const look = rowButton('Wstęp: obraz', 'Podgląd');
    look.focus();
    click(look);
    expect(document.querySelector('.editor-files__preview')).not.toBeNull();
    land({ bytes: MIB, filmsLeftOut: [] });
    await vi.waitFor(() => expect(line()).toBe('Pokój: 1,0 MiB z 32,0 MiB po kompresji'));
    expect(look.isConnected).toBe(true);
  });
});

describe('the map picture slot', () => {
  it('uploads a picture into the slot in one step, names the picture it leaves unused, and refuses beside itself', async () => {
    const { model, history, toasts, answers } = await open();
    const slot = '.editor-files__slot input[type="file"]';
    answers.set('mapa.png', Promise.resolve(picture(300, 200, { width: 300, height: 200 })));
    choose(slot, new File([new Uint8Array(1)], 'mapa.png', { type: 'image/png' }));
    await vi.waitFor(() =>
      expect(history.nextUndo?.name).toEqual({
        key: 'texts.steps.mapPicture',
        params: { name: 'mapa.png' },
      }),
    );
    expect(document.querySelector('.editor-texts__cardpicture')?.getAttribute('src')).toBe(
      objectUrls.made.at(-1),
    );
    answers.set('druga.png', Promise.resolve(picture(200, 200, { width: 200, height: 200 }, 'image/webp')));
    choose(slot, new File([new Uint8Array(1)], 'druga.png', { type: 'image/png' }));
    await vi.waitFor(() =>
      expect(toasts.at(-1)).toBe(
        'Obraz „druga.png” zapisano jako WebP: 1 KiB. Poprzedni obraz mapy „mapa” zostaje w zakładce Pliki jako nieużywany.',
      ),
    );

    answers.set('lektor.wav', Promise.resolve(recording(20)));
    choose(slot, new File([new Uint8Array(1)], 'lektor.wav', { type: 'audio/wav' }));
    await vi.waitFor(() =>
      expect(text('.editor-files__slotbox .editor-files__error')).toContain(
        'Plik „lektor.wav” to nie obraz, a tu pasuje tylko obraz.',
      ),
    );
    expect(tabNamed('Mapa').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Rozumiem');
    expect(model.meta.picture).toBeDefined();
  });
});

describe('a question’s picture slot', () => {
  const PLACE = { kind: 'question', subMap: null, question: 'q1' } as const;
  /** Question q1 „Druid” on the main map, offering texts the fixture holds. */
  function addQuestion(model: MapModel): void {
    const question = { id: 'q1', label: 'Druid', title: 't1', answers: [{ text: 't2' }, { text: 't5' }] };
    const script = ScriptDocument.parse({ ...model.main.script, questions: [question] });
    model.setDocument(null, 'script', script, ['rules']);
  }

  it('enters an upload into the question in one step, tells the slot, and names the question where the file is used', async () => {
    const { model, history, answers, stage, questions } = await open();
    addQuestion(model);
    const heard = { changed: 0, refused: [] as unknown[] };
    stage.files.listen({
      changed: () => heard.changed++,
      refused: (place) => heard.refused.push(place),
    });
    answers.set('druid.png', Promise.resolve(picture(64, 64, { width: 64, height: 64 })));
    stage.files.upload(new File([new Uint8Array(1)], 'druid.png', { type: 'image/png' }), PLACE);
    await vi.waitFor(() => expect(model.main.script.questions?.[0]?.picture).toBeDefined());
    const portrait = model.main.script.questions?.[0]?.picture;
    expect(history.nextUndo?.name.key).toBe('rules.steps.questionPicture');
    expect(heard.changed).toBeGreaterThan(0);
    expect(stage.files.view(portrait ?? null, PLACE).chosen).toBe(portrait);

    click(tabNamed('Pliki'));
    // The file keeps the name it was uploaded under; „Gdzie” names the question.
    click(rowButton('druid', 'obrazek rozmówcy: Wybór „Druid”'));
    expect(questions).toEqual([{ subMap: null, question: 'q1' }]);

    // A recording is no picture: the slot hears the refusal, which its view shows.
    answers.set('glos.wav', Promise.resolve(recording(20)));
    stage.files.upload(new File([new Uint8Array(1)], 'glos.wav', { type: 'audio/wav' }), PLACE);
    await vi.waitFor(() => expect(heard.refused).toEqual([PLACE]));
    expect(stage.files.view(portrait ?? null, PLACE).refusals).toEqual([
      'Plik „glos.wav” to nie obraz, a tu pasuje tylko obraz.',
    ]);
  });
});
