import type { UiCue } from '@open-northland/audio';
import type {
  BriefingVoice,
  HypertextBook,
  HypertextCallback,
  HypertextUserIcon,
} from '@open-northland/data';
import { LANGUAGES } from '@open-northland/data';
import type { MapViewTarget } from '@open-northland/render';
import type { MissionInfoRow } from '../../../game/map/info-lines.js';
import type { MissionGoal, MissionPage } from '../../../game/map/mission-brief.js';
import { bcp47Tag, formatMessage, isLocale, messages } from '../../../i18n/index.js';
import type { CameraGestures } from '../../../view/camera/index.js';
import type { TranslateChoice } from '../../../i18n/translate/mission-translate.js';
import { navBeamRect } from '../../nav-beam.js';
import { NOTICE_COLUMN, TOP_BAR_HEIGHT } from '../../regions.js';
import { GLYPH } from '../icons.js';
import { escapeHtml, setClass, setHidden } from '../parts/dom.js';
import { onPlaneResize, planeSize } from '../plane-size.js';
import type { ClientRect } from '../portrait-hole.js';
import { WINDOW_KNOT } from '../symbols.js';
import { shownCallbacks } from './callbacks.js';
import { chronicleSpread } from './chronicle.js';
import type { GoalMark } from './goal-marks.js';
import { openGoalCount } from './goal-marks.js';
import { goalsSpread } from './goal-markup.js';
import { FLOURISH, type FlowContext, flowMarkup, roman, type ViewSlot } from './markup.js';
import { type BookCallback, type BookPage, displayTitle, pageSegments } from './page-segments.js';
import { type BookPosition, columnCount, spreadCount, turnPage } from './paging.js';
import { type MissionHumanLookup, type UserIconBox, userIconBox } from './user-icons.js';
import { type BookView, createUnderlayCut, maskHoles, measureViews as viewsOn } from './view-holes.js';
import { type BriefingVoicePlayer, chapterVoice, createVoiceRows, sameVoice } from './voice-row.js';

export type { BookView } from './view-holes.js';

/** The book's own size in design px; a screen too small for it shrinks it whole. */
const BOOK = { w: 990, h: 620 } as const;
/** Room the book keeps from the notice column, the top bar, the beam and the screen edge. */
const BOOK_MARGIN = 16;
/** The fore-edge tabs stand this far out of the book's right edge. */
const TAB_REACH = 44;
/** One wheel turn per this many ms, so a trackpad's burst turns one page, not ten. */
const WHEEL_TURN_MS = 280;
/** The leaf's flip (foundation.css, `on-book-flip`) and a frame's margin, after which the world views
 *  are cut in again. */
const LEAF_TURN_MS = 440;
/** How often the shown world views are copied into stills, which a turning leaf shows in their place. */
const STILL_REFRESH_MS = 1000;

export type BookTab = 'brief' | 'goals' | 'history';

/** The callback a shown briefing spread acts on, in the chapter's map text language. */
export interface ShownCallback {
  readonly args: HypertextCallback['args'];
  readonly lang: string | null;
  /** The shown chapter, whose narration the owner speaks only for a page a script delivered. */
  readonly chapter: number;
}
const TABS: readonly BookTab[] = ['brief', 'goals', 'history'];

/** The translate menu's choices: the reader's own language, every game language, the map's original. */
const TRANSLATE_CHOICES: readonly TranslateChoice[] = ['auto', ...LANGUAGES, 'original'];

/** The menu's quiet note under its rows: the answers are machine-made and can be wrong. */
const translateHint = (): string => messages().hud.missionBook.translateHint;

/** One menu row per choice; each language names itself, as the settings' language list does. */
const translateItems = (): string =>
  TRANSLATE_CHOICES.map((choice) => {
    const copy = messages().hud.missionBook;
    const label =
      choice === 'auto'
        ? copy.translateAuto
        : choice === 'original'
          ? copy.translateOriginal
          : messages().mainMenu.settings.languageNames[choice];
    return `<button type="button" role="menuitemradio" class="on-book__translate-item" data-translate-choice="${choice}" aria-checked="false"><span>${escapeHtml(label)}</span></button>`;
  }).join('');

/** Where the reader stands in an open book. */
export interface BookReading {
  readonly tab: BookTab;
  readonly chapter: number;
  readonly spread: number;
  /** The history table page being read on the chronicle tab, or null for its contents. */
  readonly table: string | null;
  readonly pick: number;
}

export interface BookWindowDeps {
  readonly plane: HTMLElement;
  /** What the arrival's dim hands on, since it covers the map's canvas. */
  readonly camera: CameraGestures;
  /** The chapters so far, oldest first; each is a briefing page, or the map's fallback text (null). */
  readonly chapters: () => readonly (number | null)[];
  readonly page: (page: number | null) => MissionPage;
  readonly goals: () => readonly MissionGoal[];
  readonly infoRows: () => readonly MissionInfoRow[];
  readonly missionName: string;
  readonly history: HypertextBook | null;
  readonly missionHuman: MissionHumanLookup;
  readonly pictureUrl: (file: string) => string;
  readonly onShowOnMap: (target: MapViewTarget) => void;
  /** What the spread a layout settled on acts on: a briefing chapter's on-screen callback, or null
   *  for a spread without one or another tab. */
  readonly onCallback: (shown: ShownCallback | null) => void;
  /** Speaks the chapters' narration, which a voiced chapter's player row drives; null shows none. */
  readonly voice: BriefingVoicePlayer | null;
  /** The goal changes the player has not seen yet, which count as seen once the goal page shows them. */
  readonly takeGoalMarks: () => ReadonlyMap<string, GoalMark>;
  /** The close medallion closed the book. */
  readonly onDismiss: () => void;
  /** The book's translate menu: the choice the map's texts read by now, the choice a menu pick
   *  stores (the reader's language, the map's original, or a language to read in), and whether the
   *  option that lets the menu stand is on — off, the icon hides and nothing translates. */
  readonly translateTarget: () => TranslateChoice;
  readonly onTranslateTarget: (choice: TranslateChoice) => void;
  readonly translateEnabled: () => boolean;
  /** The notice to show while the device translation is down, or null; the reader sees why the
   *  book reads as authored instead of watching a silent retry loop. */
  readonly translateNotice?: () => string | null;
  readonly cue: (cue: UiCue) => void;
}

/** What the book shows when it opens: a chapter the script just delivered, the goals, or where the
 *  reader stood. */
export interface BookOpening {
  readonly reading: BookReading;
  /** A script delivered this chapter: it is marked new, and with `paused` the map dims behind it while
   *  the game waits. */
  readonly arrival: boolean;
  readonly paused: boolean;
}

export interface BookWindow {
  readonly element: HTMLElement;
  isOpen(): boolean;
  open(opening: BookOpening): void;
  close(): void;
  /** Once a frame: re-place on a screen change, rebuild the goal tab on a changed list. */
  refresh(): void;
  /** Rebuild the shown page, for a chapter or a named human that landed anew. */
  rebuild(): void;
  views(): readonly BookView[];
  dispose(): void;
}

/** The page's lower corner curled up with an arrow on the flap, drawn for the right page; the left
 *  page's corner mirrors it. The gradients shade the page under the fold and light the flap. */
const curl = (direction: -1 | 1): string => {
  const id = `on-curl-${direction < 0 ? 'prev' : 'next'}`;
  return `<svg viewBox="0 0 64 64" class="on-book__curl" aria-hidden="true"><defs>
    <linearGradient id="${id}-under" gradientUnits="userSpaceOnUse" x1="45" y1="45" x2="64" y2="64"><stop offset="0" stop-color="#4a3824"/><stop offset="0.55" stop-color="#9c8558"/><stop offset="1" stop-color="#b8a274"/></linearGradient>
    <linearGradient id="${id}-flap" gradientUnits="userSpaceOnUse" x1="45" y1="45" x2="29" y2="29"><stop offset="0" stop-color="#fbf4df"/><stop offset="1" stop-color="#d9c79b"/></linearGradient>
  </defs><g${direction < 0 ? ' transform="matrix(-1 0 0 1 64 0)"' : ''}><path d="M26 64L64 26V64Z" fill="url(#${id}-under)"/><path class="on-book__curl-flap" d="M26 64L64 26Q46 27.5 29 29Q27.5 46 26 64Z" fill="url(#${id}-flap)"/><path class="on-book__curl-fold" d="M26 64L64 26"/><path class="on-book__curl-arrow" d="M32.5 45C33 37.5 38.5 33.5 46 35.5M41.5 31.5l4.8 4-4 4.6"/></g></svg>`;
};

/** A page of the spread as it stood, and where it stands on the book in design px. */
interface PageShot {
  readonly page: HTMLElement;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const goalsKeyOf = (goals: readonly MissionGoal[]): string =>
  goals.map((g) => `${g.key}:${g.state}:${g.text}`).join('\n');

export function createBookWindow(deps: BookWindowDeps): BookWindow {
  const copy = messages().hud.missionBook;
  const locale = bcp47Tag();
  const scene = document.createElement('div');
  scene.className = 'on-book-scene';
  scene.hidden = true;
  scene.innerHTML = `<div class="on-book-scene__dim"></div>
    <section class="on-book" aria-label="${escapeHtml(copy.title)}">
      <div class="on-book__shadow"></div>
      <div class="on-book__cover"></div>
      <div class="on-book__trim">${WINDOW_KNOT}</div>
      <div class="on-book__tabs" role="tablist" aria-label="${escapeHtml(copy.tabsLabel)}">${TABS.map(
        (t) =>
          `<button type="button" role="tab" class="on-book__tab" data-tab="${t}" aria-selected="false"><span>${escapeHtml(copy.tabs[t])}${
            t === 'goals' ? '<span class="on-tab__count" hidden></span>' : ''
          }</span></button>`,
      ).join('')}</div>
      <div class="on-book__spread"></div>
      <div class="on-book__leaves" inert></div>
      <button type="button" class="on-medallion on-book__close" aria-label="${escapeHtml(messages().hud.shell.close)}">${GLYPH.close}</button>
      <button type="button" class="on-book__translate" aria-label="${escapeHtml(copy.translate)}" aria-haspopup="menu" aria-expanded="false">${GLYPH.translate}</button>
      <div class="on-book__translate-menu" role="menu" aria-label="${escapeHtml(copy.translate)}" hidden>${translateItems()}<p role="none" class="on-book__translate-hint">${escapeHtml(translateHint())}</p></div>
      <div class="on-book__translate-notice" role="status" hidden></div>
    </section>`;
  const book = scene.querySelector<HTMLElement>('.on-book');
  const cover = scene.querySelector<HTMLElement>('.on-book__cover');
  const spreadEl = scene.querySelector<HTMLElement>('.on-book__spread');
  const leaves = scene.querySelector<HTMLElement>('.on-book__leaves');
  const goalCount = scene.querySelector<HTMLElement>('.on-tab__count');
  const dim = scene.querySelector<HTMLElement>('.on-book-scene__dim');
  const translateButton = scene.querySelector<HTMLButtonElement>('.on-book__translate');
  const translateMenu = scene.querySelector<HTMLElement>('.on-book__translate-menu');
  const translateNotice = scene.querySelector<HTMLElement>('.on-book__translate-notice');
  if (
    book === null ||
    cover === null ||
    spreadEl === null ||
    leaves === null ||
    goalCount === null ||
    dim === null ||
    translateButton === null ||
    translateMenu === null ||
    translateNotice === null
  ) {
    throw new Error('mission book: markup');
  }
  deps.plane.append(scene);

  let reading: BookReading = { tab: 'brief', chapter: 0, spread: 0, table: null, pick: 0 };
  /** A chapter to land on its last spread once it is laid out (turning back into it). */
  let landLast = false;
  let arrival = false;
  /** The goal changes the goal page has shown during this opening; they stay marked until it closes. */
  let marks = new Map<string, GoalMark>();
  let spreads = 1;
  let slots: ViewSlot[] = [];
  let shownViews: readonly BookView[] = [];
  /** A page turn animates the leaf until this timer settles it. */
  let turning: ReturnType<typeof setTimeout> | null = null;
  /** Each view slot's still canvas; a leaf lifts copies of the ones the renderer has painted. */
  const stills = new Map<number, HTMLCanvasElement>();
  const painted = new Set<number>();
  let stillsDue = true;
  let stillsAt = Number.NEGATIVE_INFINITY;
  /** Slots whose stills went to the renderer, which paints them after this frame's read. */
  let handed: readonly number[] = [];
  /** Leaf lenses whose view had no still yet; the next copy fills them. */
  let waiting: { readonly lens: HTMLElement; readonly slot: number }[] = [];
  /** The goal list the tabs and the goal page were built from, and its content. */
  let goalsShown: readonly MissionGoal[] | null = null;
  let goalsKey = '';
  let infoShown: readonly MissionInfoRow[] | null = null;
  let placed = '';
  let lastWheel = Number.NEGATIVE_INFINITY;
  /** The shown briefing chapter's callbacks; a layout reports the last one it shows to the owner, which
   *  acts once per opening. */
  let callbacks: readonly BookCallback[] = [];
  let callbackLang: string | null = null;
  /** The shown chapter's narration, which its player row drives; null on a page without one. */
  let shownVoice: BriefingVoice | null = null;
  const voiceRows = createVoiceRows({ scene, player: deps.voice, voice: () => shownVoice, cue: deps.cue });

  const chapters = (): readonly (number | null)[] => {
    const list = deps.chapters();
    return list.length === 0 ? [null] : list;
  };
  const chapterPage = (
    index: number,
  ): {
    readonly page: BookPage;
    readonly title: string | null;
    readonly lang: string | null;
    /** The language the prose sets its `lang` attribute by: a translated page's app language. */
    readonly proseLang: string | null;
  } => {
    const list = chapters();
    const shown = deps.page(list[Math.min(index, list.length - 1)] ?? null);
    const page = pageSegments(shown.blocks);
    // The fallback text is headed by the map's name; a page without its own title gets none.
    return {
      page,
      title: shown.title !== '' ? shown.title : page.title,
      lang: shown.lang,
      proseLang: shown.proseLang ?? shown.lang,
    };
  };

  const iconBox = (icon: HypertextUserIcon): UserIconBox | null => userIconBox(icon, deps.missionHuman);
  const flowContext = (): FlowContext => ({
    pictureUrl: deps.pictureUrl,
    iconBox,
    showOnMap: copy.showOnMap,
    views: slots,
  });

  const titleMarkup = (title: string | null): string =>
    title === null
      ? FLOURISH
      : `<h3 class="on-book__title">${escapeHtml(displayTitle(title, locale))}</h3>${FLOURISH}`;

  /** `lang` is the page's map text language, whose tag sets the prose's hyphenation and line breaking;
   *  without one the prose reads in the app's. */
  const readingSpread = (head: string, flow: string, foot: string, lang: string | null = null): string => {
    const langAttr = lang !== null && isLocale(lang) ? ` lang="${bcp47Tag(lang)}"` : '';
    const col = (side: 'left' | 'right'): string =>
      `<div class="on-book__window on-book__window--${side}" data-col="${side}"><div class="on-book__flow"${langAttr}>${head}${flow}<p class="on-book__fin" aria-hidden="true">❦</p></div></div>`;
    return `<div class="on-book__page on-book__page--left">${col('left')}<p class="on-book__folio" data-folio="left"></p>
        <button type="button" class="on-book__corner on-book__corner--prev" data-turn="-1">${curl(-1)}</button></div>
      <div class="on-book__page on-book__page--right">${col('right')}<div class="on-book__foot">${foot}</div>
        <button type="button" class="on-book__corner on-book__corner--next" data-turn="1">${curl(1)}</button></div>`;
  };

  const briefMarkup = (): string => {
    const count = chapters().length;
    const index = Math.min(reading.chapter, count - 1);
    const { page, title, lang, proseLang } = chapterPage(index);
    callbacks = page.callbacks;
    callbackLang = lang;
    shownVoice = chapterVoice(page, lang, deps.voice);
    const fresh =
      arrival && index === count - 1
        ? `<span class="on-book__new">${escapeHtml(copy.newChapter)}</span>`
        : '';
    const mission = displayTitle(deps.missionName, locale);
    // The map's name heads the chapter unless the chapter's own title already says it.
    const when =
      mission === '' ||
      (title !== null &&
        displayTitle(title, locale).toLocaleLowerCase(locale) === mission.toLocaleLowerCase(locale))
        ? ''
        : `<p class="on-book__when">${escapeHtml(mission)}</p>`;
    const head = `<p class="on-book__kicker">${fresh}${escapeHtml(formatMessage(copy.chapter, { n: roman(index + 1) }))}</p>${when}${titleMarkup(title)}`;
    const flow =
      page.segments.length === 0
        ? `<p class="on-book__p">${escapeHtml(copy.noBriefing)}</p>`
        : flowMarkup(page, flowContext());
    const foot = `<span class="on-book__foot-chapter">${escapeHtml(formatMessage(copy.chapterOf, { n: index + 1, count }))}</span>
      <span class="on-book__folio" data-folio="right"></span>${shownVoice === null ? '<span></span>' : voiceRows.markup()}`;
    // The prose reads (and hyphenates) in the language the page's text is written in, which a
    // translated page names apart from the one its narration speaks.
    return readingSpread(head, flow, foot, proseLang);
  };

  const tableMarkup = (id: string): string => {
    const tables = deps.history;
    const blocks = tables !== null && Object.hasOwn(tables.pages, id) ? tables.pages[id] : undefined;
    const page = pageSegments(blocks ?? []);
    const indexTitle = tables === null ? null : pageSegments(tables.pages[tables.start] ?? []).title;
    const kicker =
      indexTitle === null
        ? ''
        : `<p class="on-book__kicker">${escapeHtml(displayTitle(indexTitle, locale))}</p>`;
    const head = `${kicker}${id === tables?.start ? FLOURISH : titleMarkup(page.title)}`;
    const back =
      id === tables?.start
        ? `<button type="button" class="on-book__back" data-back="chronicle">${GLYPH.back}${escapeHtml(copy.chronicleBack)}</button>`
        : `<button type="button" class="on-book__back" data-back="tables">${GLYPH.back}${escapeHtml(copy.tablesBack)}</button>`;
    const foot = `${back}<span class="on-book__folio" data-folio="right"></span><span></span>`;
    return readingSpread(head, flowMarkup(page, flowContext()), foot);
  };

  const syncTabs = (goals: readonly MissionGoal[]): void => {
    for (const tab of scene.querySelectorAll<HTMLElement>('[data-tab]')) {
      const selected = tab.dataset.tab === reading.tab;
      if (tab.getAttribute('aria-selected') !== String(selected))
        tab.setAttribute('aria-selected', String(selected));
    }
    const open = openGoalCount(goals);
    setHidden(goalCount, open === 0);
    const text = String(open);
    if (goalCount.textContent !== text) goalCount.textContent = text;
  };

  const underlay = createUnderlayCut(scene);
  /** The painted cover and the arrival's dim both lie over a view, so both are cut, and so are the
   *  HUD regions under the book. */
  const cutHoles = (clips: readonly ClientRect[]): void => {
    maskHoles(cover, clips);
    maskHoles(dim, clips);
    underlay.cut(clips);
  };

  /** The views on the shown spread, holes cut for them; none while the book is hidden. A turning leaf
   *  covers the new spread's holes where it lies. */
  const measureViews = (): void => {
    if (scene.hidden) {
      shownViews = [];
      cutHoles([]);
      return;
    }
    // Client px per design px of the book: the plane's scale times the book's own.
    const k = cover.offsetWidth === 0 ? 1 : cover.getBoundingClientRect().width / cover.offsetWidth;
    shownViews = viewsOn(spreadEl, slots, k);
    cutHoles(shownViews.map((v) => v.clip));
    if (shownViews.some((v) => !painted.has(v.slot))) stillsDue = true;
  };

  /** The original holds one pending callback that each drawn line overwrites, so of those shown at once
   *  only the last in reading order is acted on. The spread stands in for the original window's first
   *  frame, which may show fewer lines (approximation). */
  const fireCallbacks = (): void => {
    if (scene.hidden) return;
    const last = reading.tab === 'brief' ? shownCallbacks(spreadEl).at(-1) : undefined;
    const callback = last === undefined ? undefined : callbacks[last];
    deps.onCallback(
      callback === undefined ? null : { args: callback.args, lang: callbackLang, chapter: reading.chapter },
    );
  };

  /** Show `slot`'s still in a copied page's lens; false while the view has none. */
  const fillLens = (lens: HTMLElement, slot: number): boolean => {
    const still = stills.get(slot);
    if (still === undefined || !painted.has(slot)) return false;
    const copy = document.createElement('canvas');
    copy.className = 'on-book__still';
    copy.width = still.width;
    copy.height = still.height;
    copy.getContext('2d')?.drawImage(still, 0, 0);
    lens.replaceChildren(copy);
    return true;
  };

  /** Lay the chapter out in page columns and show the current spread's two. */
  const layout = (): void => {
    const right = spreadEl.querySelector<HTMLElement>('[data-col="right"]');
    const left = spreadEl.querySelector<HTMLElement>('[data-col="left"]');
    const rightFlow = right?.firstElementChild;
    const leftFlow = left?.firstElementChild;
    if (
      !(rightFlow instanceof HTMLElement) ||
      !(leftFlow instanceof HTMLElement) ||
      right === null ||
      left === null
    ) {
      measureViews();
      fireCallbacks();
      return;
    }
    const gap = Number.parseFloat(getComputedStyle(rightFlow).columnGap);
    const width = right.clientWidth;
    if (!Number.isFinite(gap) || width === 0) return;
    const columns = columnCount(rightFlow.scrollWidth, width, gap);
    spreads = spreadCount(columns);
    let spread = landLast ? spreads - 1 : Math.min(reading.spread, spreads - 1);
    landLast = false;
    spread = Math.max(0, spread);
    reading = { ...reading, spread };
    const leftCol = 2 * spread;
    const rightCol = leftCol + 1;
    const step = width + gap;
    leftFlow.style.transform = `translateX(${-leftCol * step}px)`;
    rightFlow.style.transform = `translateX(${-rightCol * step}px)`;
    setClass(right, 'on-book__window--blank', rightCol >= columns);
    const folio = (side: 'left' | 'right', text: string): void => {
      const node = spreadEl.querySelector(`[data-folio="${side}"]`);
      if (node !== null && node.textContent !== text) node.textContent = text;
    };
    folio('left', formatMessage(copy.folio, { n: leftCol + 1 }));
    folio(
      'right',
      rightCol < columns ? formatMessage(copy.folioOf, { n: rightCol + 1, count: columns }) : '',
    );
    const chapterCount = reading.table === null ? chapters().length : 1;
    const chapter = reading.table === null ? reading.chapter : 0;
    const prev = turnPage({ chapter, spread }, -1, spreads, chapterCount);
    const next = turnPage({ chapter, spread }, 1, spreads, chapterCount);
    const corner = (direction: -1 | 1, to: BookPosition | null): void => {
      const node = spreadEl.querySelector<HTMLButtonElement>(`[data-turn="${direction}"]`);
      if (node === null) return;
      node.disabled = to === null;
      const crosses = to !== null && to.chapter !== chapter;
      setClass(node, 'on-book__corner--chapter', crosses);
      const label =
        direction < 0
          ? crosses
            ? copy.prevChapter
            : copy.prevPage
          : crosses
            ? copy.nextChapter
            : copy.nextPage;
      node.setAttribute('aria-label', label);
    };
    corner(-1, prev);
    corner(1, next);
    measureViews();
    fireCallbacks();
  };

  const render = (): void => {
    // Off really means off: the icon hides while the option is off, taking its menu with it.
    translateButton.hidden = !deps.translateEnabled();
    if (translateButton.hidden) closeTranslateMenu();
    // Down is said, not silent: a short note why the book reads as authored.
    const notice = deps.translateNotice?.() ?? null;
    setHidden(translateNotice, notice === null);
    translateNotice.textContent = notice ?? '';
    slots = [];
    stills.clear();
    painted.clear();
    handed = [];
    // Slots are numbered anew, so a lens copied from the old content must not take a new view's still.
    waiting = [];
    leaves.replaceChildren();
    const goals = deps.goals();
    goalsShown = goals;
    infoShown = deps.infoRows();
    goalsKey = goalsKeyOf(goals);
    syncTabs(goals);
    spreadEl.className = 'on-book__spread';
    callbacks = [];
    shownVoice = null;
    if (reading.tab === 'goals') {
      for (const [key, mark] of deps.takeGoalMarks()) marks.set(key, mark);
      spreadEl.innerHTML = goalsSpread(goals, marks, displayTitle(deps.missionName, locale), infoShown);
    } else if (reading.tab === 'history' && reading.table !== null)
      spreadEl.innerHTML = tableMarkup(reading.table);
    else if (reading.tab === 'history') {
      spreadEl.innerHTML = chronicleSpread({
        chapters: chapters().map((_, i) => chapterPage(i)),
        pick: reading.pick,
        history: deps.history,
        pictureUrl: deps.pictureUrl,
        locale,
      });
    } else {
      spreadEl.innerHTML = briefMarkup();
      // A chapter with its own clip silences another chapter's; its own line plays on across the turns.
      const playing = deps.voice?.state().voice ?? null;
      if (shownVoice !== null && playing !== null && !sameVoice(playing, shownVoice)) deps.voice?.stop();
    }
    layout();
  };

  const place = (): boolean => {
    const { width, height } = planeSize(deps.plane);
    const key = `${width}x${height}`;
    if (key === placed) return false;
    placed = key;
    const left = NOTICE_COLUMN.left + NOTICE_COLUMN.width + BOOK_MARGIN;
    const right = width - BOOK_MARGIN - TAB_REACH;
    const top = TOP_BAR_HEIGHT + BOOK_MARGIN;
    const bottom = navBeamRect({ width, height }, 1).y - BOOK_MARGIN;
    const scale = Math.max(Number.EPSILON, Math.min(1, (right - left) / BOOK.w, (bottom - top) / BOOK.h));
    const w = BOOK.w * scale;
    const h = BOOK.h * scale;
    // On the screen's axis where it fits, else as far left as the notices allow.
    const x = Math.max(left, Math.min((width - w) / 2, right - w));
    const y = top + (bottom - top - h) / 2;
    book.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) scale(${scale})`;
    return true;
  };

  /** The spread's two pages as they stand now, copied, so a turn can lift the old ones over the new. */
  const shootPages = (): { readonly left: PageShot; readonly right: PageShot } | null => {
    const shot = (side: 'left' | 'right'): PageShot | null => {
      const page = spreadEl.querySelector<HTMLElement>(`.on-book__page--${side}`);
      if (page === null) return null;
      const copied = page.cloneNode(true);
      if (!(copied instanceof HTMLElement)) return null;
      for (const lens of copied.querySelectorAll<HTMLElement>('.on-book__lens')) {
        const slot = Number(lens.parentElement?.dataset.view);
        if (!fillLens(lens, slot)) waiting.push({ lens, slot });
      }
      return {
        page: copied,
        x: spreadEl.offsetLeft + page.offsetLeft,
        y: spreadEl.offsetTop + page.offsetTop,
        w: page.offsetWidth,
        h: page.offsetHeight,
      };
    };
    const left = shot('left');
    const right = shot('right');
    return left === null || right === null ? null : { left, right };
  };

  /** A page copy on its own piece of the painted vellum, placed at `x`, `y` in its parent. */
  const leafSide = (shot: PageShot, className: string, x: number, y: number): HTMLElement => {
    const node = document.createElement('div');
    node.className = className;
    Object.assign(node.style, {
      left: `${x}px`,
      top: `${y}px`,
      width: `${shot.w}px`,
      height: `${shot.h}px`,
      backgroundPosition: `${-shot.x}px ${-shot.y}px`,
    });
    node.append(shot.page);
    return node;
  };

  /** Lift the old page on the turned side and flip it over the gutter onto the other side, where its
   *  back is the new page there; the other old page lies under it until it lands. */
  const flip = (direction: -1 | 1, before: { readonly left: PageShot; readonly right: PageShot }): void => {
    leaves.replaceChildren();
    const after = shootPages();
    if (after === null) return;
    const lifted = direction > 0 ? before.right : before.left;
    const lying = direction > 0 ? before.left : before.right;
    const back = direction > 0 ? after.left : after.right;
    const gutter = (before.left.x + before.left.w + before.right.x) / 2;
    const leaf = document.createElement('div');
    leaf.className = `on-book__leaf on-book__leaf--${direction > 0 ? 'next' : 'prev'}`;
    Object.assign(leaf.style, {
      left: `${lifted.x}px`,
      top: `${lifted.y}px`,
      width: `${lifted.w}px`,
      height: `${lifted.h}px`,
      transformOrigin: `${gutter - lifted.x}px 50%`,
    });
    // The back is turned over on the leaf (foundation.css), so the flip lands it where the new page
    // stands.
    leaf.append(
      leafSide(lifted, 'on-book__side on-book__side--front', 0, 0),
      leafSide(back, 'on-book__side on-book__side--back', 0, 0),
    );
    leaves.append(leafSide(lying, 'on-book__side', lying.x, lying.y), leaf);
  };

  /** The leaf lies still: the world views are cut in again. */
  const settle = (): void => {
    turning = null;
    leaves.replaceChildren();
    waiting = [];
  };

  const turn = (direction: -1 | 1): void => {
    const table = reading.table !== null;
    const to = turnPage(
      { chapter: table ? 0 : reading.chapter, spread: reading.spread },
      direction,
      spreads,
      table ? 1 : chapters().length,
    );
    if (to === null) return;
    deps.cue('confirm');
    waiting = [];
    const before = shootPages();
    const crosses = !table && to.chapter !== reading.chapter;
    landLast = to.spread === 'last';
    reading = {
      ...reading,
      chapter: table ? reading.chapter : to.chapter,
      spread: to.spread === 'last' ? 0 : to.spread,
    };
    if (turning !== null) clearTimeout(turning);
    turning = setTimeout(settle, LEAF_TURN_MS);
    if (crosses) render();
    else layout();
    stillsDue = true;
    if (before !== null) flip(direction, before);
  };

  const show = (next: Partial<BookReading>): void => {
    reading = { ...reading, spread: 0, ...next };
    render();
  };

  const relayout = (): void => {
    if (!scene.hidden) layout();
  };
  // A change of the plane's size places the book before the frame that resized the plane paints.
  const stopPlacing = onPlaneResize(deps.plane, () => {
    if (!scene.hidden && place()) relayout();
  });

  /** The translate menu's outside-pointer listener while it stands open; null while closed. */
  let translateOutside: ((event: PointerEvent) => void) | null = null;
  /** The menu rows carry the choice the map's texts read by, marked before the menu shows. */
  const syncTranslateMenu = (): void => {
    const choice = deps.translateTarget();
    for (const item of translateMenu.querySelectorAll<HTMLElement>('[data-translate-choice]')) {
      item.setAttribute('aria-checked', String(item.dataset.translateChoice === choice));
    }
  };
  const openTranslateMenu = (): void => {
    syncTranslateMenu();
    setHidden(translateMenu, false);
    translateButton.setAttribute('aria-expanded', 'true');
    translateOutside = (event) => {
      if (
        event.target instanceof Node &&
        (translateMenu.contains(event.target) || translateButton.contains(event.target))
      ) {
        return;
      }
      closeTranslateMenu();
    };
    document.addEventListener('pointerdown', translateOutside, true);
  };
  const closeTranslateMenu = (): void => {
    if (translateOutside === null) return;
    setHidden(translateMenu, true);
    translateButton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', translateOutside, true);
    translateOutside = null;
  };

  const onClick = (event: MouseEvent): void => {
    const target = event.target instanceof Element ? event.target : null;
    const control = target?.closest<HTMLElement>(
      '[data-tab], [data-turn], .on-book__close, .on-book__translate, [data-pick], [data-read], [data-jump], [data-table], [data-back], [data-go], [data-translate-choice]',
    );
    if (control === null || control === undefined || !scene.contains(control)) return;
    const data = control.dataset;
    if (data.turn !== undefined) {
      turn(data.turn === '-1' ? -1 : 1);
      return;
    }
    if (data.translateChoice !== undefined) {
      const choice = data.translateChoice;
      if (choice === 'auto' || choice === 'original' || isLocale(choice)) {
        closeTranslateMenu();
        deps.cue('confirm');
        deps.onTranslateTarget(choice);
      }
      return;
    }
    if (control.classList.contains('on-book__translate')) {
      if (translateButton.hidden) return;
      deps.cue('confirm');
      if (translateMenu.hidden) openTranslateMenu();
      else closeTranslateMenu();
      return;
    }
    deps.cue('confirm');
    if (data.tab !== undefined) {
      const tab = TABS.find((t) => t === data.tab);
      if (tab !== undefined && tab !== reading.tab) show({ tab, table: null });
    } else if (control.classList.contains('on-book__close')) {
      deps.onDismiss();
    } else if (data.pick !== undefined) {
      show({ pick: Number(data.pick) });
    } else if (data.read !== undefined) {
      show({ tab: 'brief', chapter: Number(data.read) });
    } else if (data.jump !== undefined || data.table !== undefined) {
      const page = data.jump ?? data.table ?? '';
      if (deps.history !== null && Object.hasOwn(deps.history.pages, page))
        show({ tab: 'history', table: page });
    } else if (data.back !== undefined) {
      show({ table: data.back === 'tables' ? (deps.history?.start ?? null) : null });
    } else if (data.go !== undefined) {
      const target = slots[Number(data.go)]?.icon.target;
      if (target !== undefined && target !== null) deps.onShowOnMap(target);
    }
  };
  const onDoubleClick = (event: MouseEvent): void => {
    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-pick]') : null;
    if (row !== null) show({ tab: 'brief', chapter: Number(row.dataset.pick) });
  };
  const onWheel = (event: WheelEvent): void => {
    if (reading.tab === 'goals' || (reading.tab === 'history' && reading.table === null)) return;
    event.preventDefault();
    if (event.deltaY === 0 || event.timeStamp - lastWheel < WHEEL_TURN_MS) return;
    lastWheel = event.timeStamp;
    turn(event.deltaY > 0 ? 1 : -1);
  };
  // Pictures and late fonts change the flow; neither event bubbles, so they are caught on the way down.
  const onLoad = (event: Event): void => {
    if (event.target instanceof HTMLImageElement) relayout();
  };
  const onError = (event: Event): void => {
    if (event.target instanceof HTMLImageElement) event.target.classList.add('on-book__img--missing');
  };
  scene.addEventListener('click', onClick);
  scene.addEventListener('dblclick', onDoubleClick);
  book.addEventListener('wheel', onWheel, { passive: false });
  dim.addEventListener('wheel', (event) => deps.camera.wheel(event), { passive: false });
  dim.addEventListener('mousedown', (event) => deps.camera.press(event));
  scene.addEventListener('load', onLoad, true);
  scene.addEventListener('error', onError, true);
  const onResize = (): void => {
    placed = '';
  };
  window.addEventListener('resize', onResize);
  const resizes = new ResizeObserver(relayout);
  resizes.observe(spreadEl);

  return {
    element: scene,
    isOpen: () => !scene.hidden,
    open(opening): void {
      arrival = opening.arrival;
      marks = new Map();
      setClass(scene, 'on-book-scene--arrival', opening.arrival && opening.paused);
      reading = opening.reading;
      landLast = false;
      setHidden(scene, false);
      placed = '';
      place();
      render();
      void document.fonts.ready.then(relayout);
    },
    close(): void {
      if (turning !== null) clearTimeout(turning);
      turning = null;
      leaves.replaceChildren();
      waiting = [];
      closeTranslateMenu();
      setHidden(scene, true);
      voiceRows.hide();
      arrival = false;
      shownViews = [];
      cutHoles([]);
    },
    refresh(): void {
      if (scene.hidden) return;
      if (handed.length > 0) {
        for (const slot of handed) painted.add(slot);
        handed = [];
        waiting = waiting.filter(({ lens, slot }) => !fillLens(lens, slot));
      }
      if (performance.now() - stillsAt > STILL_REFRESH_MS) stillsDue = true;
      if (place()) relayout();
      voiceRows.refresh(spreadEl);
      // The goal states follow the sim; the reading pages never move under the reader.
      const goals = deps.goals();
      const info = deps.infoRows();
      if (goals === goalsShown && info === infoShown) return;
      const infoChanged = info !== infoShown;
      infoShown = info;
      goalsShown = goals;
      const key = goalsKeyOf(goals);
      if (key === goalsKey && !infoChanged) return;
      goalsKey = key;
      if (reading.tab === 'goals') {
        const scrolls = [...spreadEl.querySelectorAll('.on-book__sheet')].map((sheet) => sheet.scrollTop);
        render();
        spreadEl.querySelectorAll('.on-book__sheet').forEach((sheet, i) => {
          sheet.scrollTop = scrolls[i] ?? 0;
        });
      } else syncTabs(goals);
    },
    rebuild(): void {
      if (!scene.hidden) render();
    },
    views(): readonly BookView[] {
      if (!stillsDue || shownViews.length === 0) return shownViews;
      stillsDue = false;
      handed = shownViews.map((view) => view.slot);
      stillsAt = performance.now();
      return shownViews.map((view) => {
        let still = stills.get(view.slot);
        if (still === undefined) {
          still = document.createElement('canvas');
          stills.set(view.slot, still);
        }
        return { ...view, still };
      });
    },
    dispose(): void {
      if (turning !== null) clearTimeout(turning);
      closeTranslateMenu();
      resizes.disconnect();
      stopPlacing();
      underlay.dispose();
      voiceRows.dispose();
      window.removeEventListener('resize', onResize);
      scene.remove();
    },
  };
}
