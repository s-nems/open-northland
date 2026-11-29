import { NARRATION_IDLE } from '@open-northland/audio';
import { type BriefingVoice, briefingVoiceKey, callbackVoice, type Language } from '@open-northland/data';
import type { AssetId } from '@open-northland/data/map-format';
import type { MissionPage } from '../../../../../game/map/mission-brief.js';
import { type BookReading, createBookWindow } from '../../../../../hud/dom/mission-book/book-window.js';
import { pageSegments } from '../../../../../hud/dom/mission-book/page-segments.js';
import { type BriefingVoicePlayer, sameVoice } from '../../../../../hud/dom/mission-book/voice-row.js';
import { element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../../hud/dom/parts/segmented.js';
import { forgetPlane } from '../../../../../hud/dom/plane-size.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import type { CameraGestures } from '../../../../../view/camera/index.js';
import type { FileMedia } from '../files/media.js';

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
  /** The recording each clip of the page's briefing plays, by `briefingVoiceKey`. */
  readonly recordings: ReadonlyMap<string, AssetId>;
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

/** Where the preview finds the map's files: the player, and the URL of a page's picture file, null
 *  where the session holds no such picture. */
export interface PageBookFiles {
  readonly media: FileMedia;
  pictureUrl(file: string): string | null;
}

export interface PageBook {
  readonly element: HTMLElement;
  show(view: PageBookView): void;
  /** Turn the book to the spread that shows block `block` of the shown page. */
  turnTo(block: number): void;
  /** The player started, held or stopped a recording: the narration row follows. */
  played(): void;
  dispose(): void;
}

const READING: BookReading = { tab: 'brief', chapter: 0, spread: 0, table: null, pick: 0 };
/** The one chapter the preview's book holds. */
const CHAPTERS: readonly (number | null)[] = [null];

/**
 * „Tak wygląda w księdze misji”: the page in the game's own mission book,
 * shrunk to fit its box and never past its own size, in the required language or the second one. The
 * book turns its pages as in a match; its tabs and close medallion belong to a match and do not show.
 * A press on one of the page's paragraphs or pictures hands its segment to `select`.
 * A wheel over it scrolls the tab, which in a match turns a page. Its pictures come from the session's
 * files, and a voiced page's narration row plays its recording on the editor's player.
 */
export function createPageBook(
  words: PagesWords,
  pick: (language: Language) => void,
  files: PageBookFiles,
  select: (segment: number) => void,
): PageBook {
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
  // A press on a paragraph or a picture of the page asks for the block it shows.
  host.addEventListener('click', (event) => {
    const shown =
      event.target instanceof Element ? event.target.closest<HTMLElement>('[data-segment]') : null;
    const segment = Number(shown?.dataset.segment);
    if (shown !== null && Number.isInteger(segment)) select(segment);
  });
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

  /** The narration row follows the player every frame while the preview's recording plays. */
  let frame: number | null = null;
  const follow = (): void => {
    if (frame !== null) return;
    const tick = (): void => {
      frame = null;
      book.refresh();
      if (voice.state().status === 'playing') frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  };
  const voice = previewVoice(files.media, () => view, follow);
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
    pictureUrl: (file) => files.pictureUrl(file),
    onShowOnMap: () => undefined,
    onCallback: () => undefined,
    voice,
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
      follow();
    },
    turnTo(block) {
      const blocks = view?.page.blocks ?? [];
      // The segment the block made is the last one of the page read up to it.
      book.turnToSegment(pageSegments(blocks.slice(0, block + 1)).segments.length - 1);
    },
    played: follow,
    dispose() {
      if (frame !== null) cancelAnimationFrame(frame);
      voice.stop();
      book.dispose();
      // The book measures its own plane, which a hidden tab never resized: the watch goes with it.
      forgetPlane(host);
    },
  };
}

/**
 * The book's narration player over the editor's `media`: a clip speaks the recording the shown view's
 * `recordings` holds for it, and can speak once the session holds its bytes. Its line is the clip the
 * book started while the player stands on that recording, else the shown page's clip whose recording
 * the player stands on, as a slot started it. `follow` is told each time the line moves.
 */
function previewVoice(
  media: FileMedia,
  shown: () => PageBookView | null,
  follow: () => void,
): BriefingVoicePlayer {
  let line: BriefingVoice | null = null;
  const assetOf = (voice: BriefingVoice): AssetId | undefined =>
    shown()?.recordings.get(briefingVoiceKey(voice));
  /** The clips the shown page speaks. */
  const spoken = (): BriefingVoice[] => {
    const page = shown()?.page;
    return (page?.blocks ?? []).flatMap((block) => {
      const voice = block.kind === 'callback' ? callbackVoice(page?.lang ?? null, block.args) : null;
      return voice === null ? [] : [voice];
    });
  };
  const speaking = (): BriefingVoice | null => {
    const current = media.current;
    if (current === null) return null;
    if (line !== null && assetOf(line) === current) return line;
    return spoken().find((voice) => assetOf(voice) === current) ?? null;
  };
  const play = (voice: BriefingVoice): void => {
    const asset = assetOf(voice);
    if (asset === undefined) return;
    line = voice;
    media.play(asset);
    follow();
  };
  return {
    has: (voice) => assetOf(voice) !== undefined,
    available(voice) {
      const asset = assetOf(voice);
      return asset !== undefined && media.url(asset) !== null;
    },
    play,
    stop() {
      if (speaking() !== null) media.stop();
      line = null;
    },
    toggle(voice) {
      const asset = assetOf(voice);
      if (asset === undefined) return;
      line = voice;
      media.toggle(asset);
      follow();
    },
    seek(voice, atS) {
      if (!sameVoice(speaking(), voice)) return;
      media.seek(atS);
      follow();
    },
    rate: () => media.rate,
    setRate(rate) {
      media.setRate(rate);
      follow();
    },
    state() {
      const voice = speaking();
      return voice === null ? { ...NARRATION_IDLE, voice: null } : { ...media.state(), voice };
    },
  };
}
