import { IN_THREAD_ENVELOPES } from '@open-northland/content/transfer/index';
import { createHistory, type History, type StepInfo } from '@open-northland/editor/history';
import { type EditorDocument, type MapModel, openMapModel } from '@open-northland/editor/model';
import type { MapDocuments, PictureType, RecordingProfile } from '@open-northland/map-format';
import { vi } from 'vitest';
import { textsFixture } from '../../../editor/test/fixtures/texts.js';
import type { FilmPreview } from '../../src/controls/film-preview.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import type { MapChoice } from '../../src/reading/map-choices.js';
import type { GameSoundPlayer } from '../../src/shell/game-sound.js';
import type { MapPick } from '../../src/shell/map/armed.js';
import { createRoomSize } from '../../src/stages/texts/files/room-size.js';
import {
  createTextsStage,
  type RuleOpening,
  type RulesThing,
  type TextsStage,
} from '../../src/stages/texts/stage.js';
import type { UploadConverter, UploadOutcome } from '../../src/uploads/convert.js';
import type { FilmConversion, FilmConverter } from '../../src/uploads/film/converter.js';
import { createFilmJobs, type FilmJobs } from '../../src/uploads/film/jobs.js';
import type { FilmOutcome, FilmStep } from '../../src/uploads/film/protocol.js';
import { testSoundPlayer } from './game-sounds.js';

/** Design px the table's view is tall: every row of the fixture fits. */
const VIEW_HEIGHT = 900;

class NoResizes {
  observe(): void {}
  disconnect(): void {}
}

/**
 * What jsdom lacks for the Texts stage: a size for the table's view, no resize observer, a modal dialog
 * that opens and closes, and fonts that never finish loading for the mission book. Call in `beforeEach`;
 * `vi.restoreAllMocks()` and `vi.unstubAllGlobals()` undo all but the fonts.
 */
export function stubTextsLayout(): void {
  vi.stubGlobal('ResizeObserver', NoResizes);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW_HEIGHT);
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: new Promise(() => {}) } });
}

export interface OpenedTexts {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly stage: TextsStage;
  /** Each rule the stage asked the Rules stage to open, with where and the trail back. */
  readonly opened: readonly { readonly rule: string; readonly from: RuleOpening }[];
  /** Each rule of another scope the stage asked the editor to show. */
  readonly openedElsewhere: readonly { readonly subMap: string | null; readonly rule: string }[];
  /** Each question the stage asked the editor to show in Reguły, with its scope. */
  readonly openedQuestions: readonly { readonly subMap: string | null; readonly question: string }[];
  /** Every „Pokaż na mapie” of a page: the map the page belongs to and the nodes it shows. */
  readonly shownNodes: readonly { readonly subMap: string | null; readonly nodes: readonly unknown[] }[];
  /** Each group or recipe the stage asked the Rules stage to open. */
  readonly openedThings: readonly RulesThing[];
  /** Each player the stage asked the Players stage to open. */
  readonly openedPlayers: readonly number[];
  /** Every toast the stage showed, in order. */
  readonly toasts: readonly string[];
  /** Every pick the stage armed the map for, the last one last. */
  readonly picks: readonly MapPick[];
  /** The pick the map waits on now, null once it landed, was cancelled or was released. */
  readonly armed: () => MapPick | null;
  /** Each film the stage played, by id and title. */
  readonly watched: readonly { readonly id: string; readonly title: string }[];
}

/** A converter for tests no upload reaches. */
export const NO_UPLOADS: UploadConverter = {
  convert: () => Promise.reject(new Error('no upload in this test')),
  dispose: () => {},
};

/** A converter that answers each upload by its file's name, as the test sets it in `answers`. */
export function fakeUploads() {
  const answers = new Map<string, Promise<UploadOutcome>>();
  /** The recording profile each file was converted in, by its name; none where its source picks. */
  const profiles = new Map<string, RecordingProfile | undefined>();
  const converter: UploadConverter = {
    convert: (file, profile) => {
      profiles.set(file.name, profile);
      return answers.get(file.name) ?? Promise.reject(new Error(`no answer for ${file.name}`));
    },
    dispose: () => {},
  };
  return { answers, converter, profiles };
}

/** A film converter for tests no film reaches. */
export const NO_FILMS: FilmConverter = {
  convert: () => Promise.reject(new Error('no film in this test')),
  dispose: () => {},
};

/** A film converter that answers each film by its file's name, as the test sets it in `answers`;
 *  `progress` moves the conversion of a name on, and `cancelled` names the conversions aborted. */
export function fakeFilms() {
  const answers = new Map<string, Promise<FilmOutcome>>();
  const conversions = new Map<string, FilmConversion | undefined>();
  const cancelled: string[] = [];
  const converter: FilmConverter = {
    convert: (file, conversion) => {
      const name = file instanceof File ? file.name : '';
      conversions.set(name, conversion);
      conversion?.signal?.addEventListener('abort', () => cancelled.push(name));
      return answers.get(name) ?? Promise.reject(new Error(`no answer for ${name}`));
    },
    dispose: () => {},
  };
  const progress = (name: string, step: FilmStep, share: number): void =>
    conversions.get(name)?.onProgress?.(step, share);
  return { answers, converter, progress, cancelled };
}

/** A converted film of `bytes` bytes, kept as uploaded, with a picture of `width` by `height` px as
 *  its poster, or none for `noPoster`. */
export const film = (
  bytes: number,
  poster: { readonly width: number; readonly height: number } | 'noPoster' = { width: 64, height: 36 },
): FilmOutcome => {
  const converted = {
    bytes: new Uint8Array(bytes).fill(bytes % 251),
    width: 854,
    height: 480,
    seconds: 12,
    sound: true,
    kept: false,
  };
  if (poster === 'noPoster') return { kind: 'noPoster', film: converted };
  return {
    kind: 'converted',
    film: converted,
    poster: {
      kind: 'picture',
      type: 'image/png',
      bytes: new Uint8Array([poster.width, poster.height, 7]),
      width: poster.width,
      height: poster.height,
      source: poster,
    },
  };
};

/** A converted picture of `width` by `height` px, scaled from `source`, stored as `type`. */
export const picture = (
  width: number,
  height: number,
  source: { width: number; height: number },
  type: PictureType = 'image/png',
): UploadOutcome => ({
  kind: 'converted',
  upload: {
    kind: 'picture',
    type,
    bytes: new Uint8Array([width, height, 1]),
    width,
    height,
    source,
  },
});

/** A converted recording of `bytes` bytes, whose bytes, and so its id, follow from the count. */
export const recording = (bytes: number): UploadOutcome => ({
  kind: 'converted',
  upload: { kind: 'recording', ogg: new Uint8Array(bytes).fill(bytes % 251) },
});

/** An answer the test settles when it likes. */
export function later() {
  let settle = (_: UploadOutcome) => {};
  const answer = new Promise<UploadOutcome>((resolve) => {
    settle = resolve;
  });
  return { answer, settle };
}

/** Picks `file` in the hidden file input `input`. */
export function choose(input: HTMLInputElement | null, file: File): void {
  if (input === null) throw new Error('no file input');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}

/** The Texts stage in Polish over `documents`, by default the texts fixture, appended to the page,
 *  converting uploads with `uploads` and films with `films`, playing the game's sounds through `sounds`
 *  and offering `maps` to be a mode of. With `kept` it shows the model and history of a stage before,
 *  as a view the session builds again does. */
export async function openTextsStage(
  documents: MapDocuments & { readonly editor?: EditorDocument } = textsFixture().map,
  uploads: UploadConverter = NO_UPLOADS,
  sounds: GameSoundPlayer = testSoundPlayer(),
  maps: readonly MapChoice[] = [],
  films: FilmConverter | FilmJobs = NO_FILMS,
  kept?: { readonly model: MapModel; readonly history: History },
): Promise<OpenedTexts> {
  const words = await loadEditorMessages('pol');
  const model = kept?.model ?? openMapModel(documents);
  const history = kept?.history ?? createHistory();
  const opened: { rule: string; from: RuleOpening }[] = [];
  const openedThings: RulesThing[] = [];
  const openedElsewhere: { subMap: string | null; rule: string }[] = [];
  const openedQuestions: { subMap: string | null; question: string }[] = [];
  const shownNodes: { subMap: string | null; nodes: readonly unknown[] }[] = [];
  const openedPlayers: number[] = [];
  const toasts: string[] = [];
  const picks: MapPick[] = [];
  const watched: { id: string; title: string }[] = [];
  const filmPreview: FilmPreview = {
    play: (id, title) => {
      watched.push({ id, title });
      return true;
    },
    dispose: () => {},
  };
  let armed: MapPick | null = null;
  // As the shell's armed map: arming again cancels the pick before, and a pick that does not stay ends
  // as it lands.
  const arm = (pick: MapPick): void => {
    const before = armed;
    armed = null;
    before?.cancelled();
    if (pick.tool === true) {
      armed = pick;
      picks.push(pick);
      return;
    }
    const lands =
      <Args extends unknown[]>(answer: (...args: Args) => void) =>
      (...args: Args): void => {
        if (armed === held && !pick.stays) armed = null;
        answer(...args);
      };
    const { enter } = pick;
    const held: MapPick = {
      ...pick,
      picked: lands(pick.picked),
      ...(enter === undefined ? {} : { enter: lands(enter) }),
    };
    armed = held;
    picks.push(held);
  };
  const stage = createTextsStage({
    words,
    model,
    scope: model.main,
    history,
    frame: () => document.body,
    scale: () => 1,
    openRule: (rule, from) => opened.push({ rule, from }),
    openRuleIn: (subMap, rule) => openedElsewhere.push({ subMap, rule }),
    openQuestionIn: (subMap, question) => openedQuestions.push({ subMap, question }),
    showNodes: (subMap, nodes) => shownNodes.push({ subMap, nodes }),
    arm,
    release: () => {
      armed = null;
    },
    openInRules: (thing) => openedThings.push(thing),
    openPlayer: (seat) => openedPlayers.push(seat),
    toast: (text) => toasts.push(text),
    uploads,
    films: 'follow' in films ? films : createFilmJobs(films),
    filmPreview,
    room: createRoomSize(model, IN_THREAD_ENVELOPES),
    sounds,
    maps,
  });
  document.body.append(stage.element);
  // Shown, as the shell opens it.
  stage.opened();
  return {
    words,
    model,
    history,
    stage,
    opened,
    openedElsewhere,
    openedQuestions,
    shownNodes,
    openedThings,
    openedPlayers,
    toasts,
    picks,
    armed: () => armed,
    watched,
  };
}

export const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
export const key = (target: Element, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

/** The tab of the stage whose words start with `name`. */
export function tabNamed(name: string): Element {
  const found = [...document.querySelectorAll('.on-tab')].find((tab) => tab.textContent?.startsWith(name));
  if (found === undefined) throw new Error(`no tab ${name}`);
  return found;
}

export function buttonNamed(name: string): HTMLButtonElement {
  const buttons = [...document.querySelectorAll('button')];
  const found =
    buttons.find((node) => node.textContent?.trim() === name) ??
    buttons.find((node) => node.getAttribute('aria-label') === name);
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

/** The language bar's chip of the optional language named `name`. */
export function languageChip(name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('.editor-texts__lang-main')].find(
    (chip) => chip.querySelector('b')?.textContent === name,
  );
  if (found === undefined) throw new Error(`no language chip ${name}`);
  return found;
}

/** The model tells the stage a change after the step, in a microtask. */
export const settled = () => Promise.resolve();

/** The name of the step an undo or redo just took, as the shell hands it to the stage. */
export function stepName(step: StepInfo | null): StepInfo['name'] {
  if (step === null) throw new Error('no step to undo or redo');
  return step.name;
}
