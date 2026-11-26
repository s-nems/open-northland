import { NARRATION_IDLE } from '@open-northland/audio';
import { briefingVoiceKey, type Language } from '@open-northland/data';
import type { MissionPage } from '../../../../../game/map/mission-brief.js';
import { type BookReading, createBookWindow } from '../../../../../hud/dom/mission-book/book-window.js';
import type { BriefingVoicePlayer } from '../../../../../hud/dom/mission-book/voice-row.js';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../../hud/dom/parts/segmented.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { CameraGestures } from '../../../../../view/camera/index.js';

type PagesWords = EditorMessages['texts']['pages'];

/** The preview stands over no map, so the book's dim moves no camera. */
const NO_CAMERA: CameraGestures = { key: () => false, press: () => undefined, wheel: () => undefined };

/** One language the preview can show, and its name. */
export interface PreviewLanguage {
  readonly language: Language;
  readonly name: string;
}

export interface PageBookView {
  /** Which page shows; a new one opens the book at its start. */
  readonly key: string;
  /** The map's name as the book prints it over the chapter. */
  readonly mission: string;
  readonly page: MissionPage;
  /** The clips the page speaks that hold a recording, by `briefingVoiceKey`. */
  readonly recorded: ReadonlySet<string>;
  /** The required language, the second one when the bar shows one, and the one the preview reads. */
  readonly languages: {
    readonly required: PreviewLanguage;
    readonly beside: PreviewLanguage | null;
    readonly shown: Language;
  };
  /** What the book shows otherwise than the page will look, said over it. */
  readonly gaps: readonly string[];
  /** What else the preview should say, under it. */
  readonly notes: readonly string[];
}

export interface PageBook {
  readonly element: HTMLElement;
  show(view: PageBookView): void;
  dispose(): void;
}

const READING: BookReading = { tab: 'brief', chapter: 0, spread: 0, table: null, pick: 0 };
/** The one chapter the preview's book holds. */
const CHAPTERS: readonly (number | null)[] = [null];

/**
 * „Tak wygląda w księdze misji” (UI.md "Tab „Odprawy”"): the page in the game's own mission book,
 * shrunk to fit its box and never past its own size, in the required language or the second one. The
 * book turns its pages as in a match; its tabs and close medallion belong to a match and do not show.
 * A wheel over it scrolls the tab, which in a match turns a page. The editor plays no recording: a
 * voiced page shows its narration row as unavailable and out of reach.
 */
export function createPageBook(words: PagesWords, pick: (language: Language) => void): PageBook {
  const root = element('aside', 'editor-pages__preview');
  const head = element('div', 'editor-pages__previewhead');
  const title = element('h3', 'on-section');
  write(title, words.preview);
  let view: PageBookView | null = null;
  const switcher = createSegmented(['required', 'beside'] as const, words.previewLanguage, (key) => {
    const chosen = view?.languages[key];
    if (chosen !== null && chosen !== undefined) pick(chosen.language);
  });
  head.append(title, switcher.element);
  const host = element('div', 'editor-pages__book');
  // The column scrolls under the wheel; the book's own wheel turns would hold it.
  host.addEventListener('wheel', (event) => event.stopPropagation(), { capture: true });
  const gaps = element('div', 'editor-pages__previewnotes');
  const notes = element('div', 'editor-pages__previewnotes');
  root.append(head, gaps, host, notes);
  const say = (box: HTMLElement, lines: readonly string[]): void =>
    box.replaceChildren(
      ...lines.map((text) => {
        const line = element('p', 'editor-note');
        write(line, text);
        return line;
      }),
    );

  const silent: BriefingVoicePlayer = {
    has: (voice) => view?.recorded.has(briefingVoiceKey(voice)) ?? false,
    available: () => false,
    play: () => undefined,
    stop: () => undefined,
    toggle: () => undefined,
    seek: () => undefined,
    rate: () => 1,
    setRate: () => undefined,
    state: () => ({ ...NARRATION_IDLE, voice: null }),
  };
  const book = createBookWindow({
    plane: host,
    camera: NO_CAMERA,
    area: ({ width, height }) => ({ left: 0, top: 0, right: width, bottom: height }),
    chapters: () => CHAPTERS,
    page: () => view?.page ?? { title: '', blocks: [], lang: null },
    goals: () => [],
    infoRows: () => [],
    get missionName() {
      return view?.mission ?? '';
    },
    history: null,
    missionHuman: () => null,
    pictureUrl: () => null,
    onShowOnMap: () => undefined,
    onCallback: () => undefined,
    voice: silent,
    takeGoalMarks: () => new Map(),
    onDismiss: () => undefined,
    cue: () => undefined,
  });

  return {
    element: root,
    show(next) {
      const opened = view?.key !== next.key;
      view = next;
      const { required, beside, shown } = next.languages;
      setHidden(switcher.element, beside === null);
      switcher.update(
        { required: { label: required.name }, beside: { label: beside?.name ?? '' } },
        shown === required.language ? 'required' : 'beside',
      );
      say(gaps, next.gaps);
      say(notes, next.notes);
      if (opened) book.open({ reading: READING, arrival: false, paused: false });
      else book.rebuild();
      for (const row of host.querySelectorAll('.on-voice')) row.setAttribute('inert', '');
    },
    dispose() {
      book.dispose();
    },
  };
}
