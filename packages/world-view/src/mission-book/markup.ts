import type { HypertextPicture, HypertextUserIcon } from '@open-northland/data';
import { GLYPH } from '@open-northland/ui/icons';
import { escapeHtml } from '@open-northland/ui/parts/dom';
import type { BookPage, BookSegment } from './page-segments.js';
import type { UserIconBox } from './user-icons.js';

/**
 * The book's markup for one page of hypertext: the segments set as a flowing text with its pictures
 * and world views where the author placed them. Sizes are design px of the page column.
 */

/** A picture or a world view fits the text column, less the frame around it. */
export const FIGURE = { w: 318, h: 230 } as const;
/** The page's pictures are small scans; past this they blur. */
const MAX_UPSCALE = 1.25;
/** A picture this narrow is a head-and-shoulders portrait (164 × 136 in the campaigns): an oval, no
 *  frame. */
const PORTRAIT_MAX_W = 200;
/** World views of one row sit side by side, at most this many across. */
const VIEWS_ACROSS = 2;
const VIEW_GAP = 8;
/** A figure card keeps the original's 50 × 80 box, enlarged by this. */
export const CARD_ZOOM = 1.25;
/** A spoken line this short moves whole to the next page rather than leave its portrait behind. */
const SHORT_SPEECH = 260;
/** The drop capital spans two lines, so it opens only a paragraph that surely wraps: a one-line
 *  paragraph at a page's foot would cut the capital off at the page edge. A full line holds about 50. */
const DROP_CAP_MIN_CHARS = 90;
/** CSS includes leading punctuation in ::first-letter, so only letter-led prose gets an initial. */
const NARRATIVE_OPENING = /^\p{L}/u;

export const FLOURISH =
  '<svg viewBox="0 0 120 16" class="on-book__flourish" aria-hidden="true"><path d="M2 8h44M74 8h44" stroke="currentColor" stroke-width="1"/><path d="M60 2l6 6-6 6-6-6z" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="60" cy="8" r="1.6" fill="currentColor"/><path d="M46 8c4-4 6-4 8 0M74 8c-4 4-6 4-8 0" fill="none" stroke="currentColor" stroke-width="1"/></svg>';

/** One world view on the page: the box the renderer paints, in design px, and what it shows. */
export interface ViewSlot {
  readonly icon: UserIconBox;
  /** World px per design px: a map view shows the world at the HUD's own scale, a card enlarges its
   *  figure with the card. */
  readonly zoom: number;
}

/** A film's poster as the page sets it: the film's asset id, its play button's accessible name, and
 *  the note that stands in for the button where this copy of the map lacks the film. */
export interface FilmPoster {
  readonly id: string;
  readonly name: string;
  readonly note: string | null;
}

export interface FlowContext {
  /** Null where this copy of the map holds no such picture: the book draws none. */
  readonly pictureUrl: (file: string) => string | null;
  /** How a film's poster sets, by the film's asset id; absent or null sets it as a plain picture. */
  readonly film?: (id: string) => FilmPoster | null;
  /** The box a `<usericon>` draws, or null when it draws nothing. */
  readonly iconBox: (icon: HypertextUserIcon) => UserIconBox | null;
  readonly showOnMap: string;
  /** Collects the views in document order; a view's markup carries its index. */
  readonly views: ViewSlot[];
}

/** The size the book draws `picture` at, in design px, and whether it draws it as a portrait. */
export function figureBox(picture: Pick<HypertextPicture, 'width' | 'height'>): {
  readonly w: number;
  readonly h: number;
  readonly portrait: boolean;
} {
  const scale = Math.min(FIGURE.w / picture.width, FIGURE.h / picture.height, MAX_UPSCALE);
  return {
    w: Math.round(picture.width * scale),
    h: Math.round(picture.height * scale),
    portrait: picture.width <= PORTRAIT_MAX_W,
  };
}

/** The play mark over a film's poster, in the book and on the editor's page alike. */
export const FILM_PLAY_MARK =
  '<svg class="on-film-mark" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="22"/><path d="M19 14.5v19l15-9.5z"/></svg>';

function figure(picture: HypertextPicture, url: string | null, film: FilmPoster | null = null): string {
  if (url === null) return '';
  const { w, h, portrait } = figureBox(picture);
  const img = (className: string): string =>
    `<img class="${className}" src="${escapeHtml(url)}" width="${w}" height="${h}" alt="">`;
  // A poster keeps the picture's place and size and is never drawn as a portrait.
  if (film !== null) {
    const plate = `<span class="on-book__plate on-book__plate--film">${img('on-book__img')}</span>`;
    const body =
      film.note === null
        ? `<button type="button" class="on-book__film" data-film="${escapeHtml(film.id)}" aria-label="${escapeHtml(film.name)}">${plate}${FILM_PLAY_MARK}</button>`
        : `${plate}<figcaption class="on-book__film-note">${escapeHtml(film.note)}</figcaption>`;
    return `<figure class="on-book__fig on-book__fig--film">${body}</figure>`;
  }
  if (portrait) {
    return `<figure class="on-book__fig on-book__fig--portrait">${img('on-book__img on-book__img--portrait')}</figure>`;
  }
  return `<figure class="on-book__fig"><span class="on-book__plate">${img('on-book__img')}</span></figure>`;
}

/** The size the book draws a view of `box` at, a map view one of `across` side by side (design px). */
export function viewSize(
  box: Pick<UserIconBox, 'w' | 'h'>,
  card: boolean,
  across: number,
): { readonly w: number; readonly h: number } {
  if (card) return { w: Math.round(box.w * CARD_ZOOM), h: Math.round(box.h * CARD_ZOOM) };
  const w = Math.floor((FIGURE.w - (across - 1) * VIEW_GAP) / across);
  return { w, h: Math.round((w * box.h) / box.w) };
}

function views(icons: readonly HypertextUserIcon[], ctx: FlowContext): string {
  const boxes = icons.flatMap((icon) => ctx.iconBox(icon) ?? []);
  if (boxes.length === 0) return '';
  const maps = boxes.filter((b) => b.soloFill === undefined);
  const across = Math.min(VIEWS_ACROSS, Math.max(1, maps.length));
  const cells = boxes.map((box) => {
    const card = box.soloFill !== undefined;
    const { w, h } = viewSize(box, card, across);
    const index = ctx.views.push({ icon: box, zoom: card ? CARD_ZOOM : 1 }) - 1;
    // A card whose human is gone gets no hole, so the page paints its fill; over a hole the renderer does.
    const fill =
      box.soloFill === undefined || box.target !== null
        ? ''
        : `;background:#${box.soloFill.toString(16).padStart(6, '0')}`;
    const lens = `<span class="on-book__lens" style="width:${w}px;height:${h}px${fill}"></span>`;
    const label = escapeHtml(ctx.showOnMap);
    // Only the pin moves the map, which closes the book; a click on the picture itself does nothing.
    const go =
      box.target === null
        ? ''
        : `<button type="button" class="on-book__go" data-go="${index}" aria-label="${label}">${GLYPH.pin}${card ? '' : `<span>${label}</span>`}</button>`;
    return `<span class="on-book__view${card ? ' on-book__view--card' : ''}" data-view="${index}">${lens}${go}</span>`;
  });
  return `<div class="on-book__views on-book__views--${across}">${cells.join('')}</div>`;
}

/** The class that keeps the author's empty lines before a segment. */
const spaceClass = (s: BookSegment): string => (s.space === undefined ? '' : ` on-book__space--${s.space}`);

/** Whether paragraph `s`, the first narration of its page, opens with the drop capital. */
export function opensWithInitial(s: Extract<BookSegment, { kind: 'para' }>): boolean {
  return (
    s.link === null &&
    (s.align === 'left' || s.align === 'justify') &&
    NARRATIVE_OPENING.test(s.text) &&
    s.text.length >= DROP_CAP_MIN_CHARS
  );
}

function paragraph(s: Extract<BookSegment, { kind: 'para' }>, first: boolean): string {
  const text = escapeHtml(s.text).replace(/\n/g, '<br>');
  const classes = ['on-book__p'];
  if (first && opensWithInitial(s)) classes.push('on-book__p--first');
  // The book justifies all prose, so only a centred or right-aligned line carries its own class.
  if (s.align === 'center' || s.align === 'right') classes.push(`on-book__p--${s.align}`);
  if (s.tone !== null) classes.push(`on-book__p--${s.tone}`);
  const body =
    s.link === null
      ? text
      : `<button type="button" class="on-book__jump" data-jump="${escapeHtml(s.link)}">${text}</button>`;
  return `<p class="${classes.join(' ')}${spaceClass(s)}">${body}</p>`;
}

function speech(s: Extract<BookSegment, { kind: 'speech' }>, ctx: FlowContext): string {
  const url = s.portrait === null ? null : ctx.pictureUrl(s.portrait.file);
  const face = url === null ? '' : `<img class="on-book__face" src="${escapeHtml(url)}" alt="">`;
  const who =
    s.speaker === null || s.speaker === '' ? '' : `<b class="on-book__who">${escapeHtml(s.speaker)}</b>`;
  const classes = ['on-book__speech'];
  if (url !== null) classes.push('on-book__speech--face');
  if (s.text.length <= SHORT_SPEECH) classes.push('on-book__speech--keep');
  return `<div class="${classes.join(' ')}${spaceClass(s)}">${face}<p>${who}${escapeHtml(s.text)}</p></div>`;
}

/** A callback's marker: an empty line-wide box where its callback stands, `data-callback` its index on the page. */
const callbackMarker = (index: number): string =>
  `<span class="on-book__callback" data-callback="${index}" aria-hidden="true"></span>`;

/** The segments as one flowing column; the first narration opens with a drop capital. */
export function flowMarkup(page: BookPage, ctx: FlowContext): string {
  const out: string[] = [];
  let first = true;
  const callbacksBefore = (at: number): void => {
    page.callbacks.forEach((callback, index) => {
      if (callback.before === at) out.push(callbackMarker(index));
    });
  };
  for (const [at, s] of page.segments.entries()) {
    callbacksBefore(at);
    switch (s.kind) {
      case 'heading':
        out.push(
          `<h4 class="on-book__sub${s.tone === undefined ? '' : ` on-book__sub--${s.tone}`}${spaceClass(s)}">${escapeHtml(s.text)}</h4>`,
        );
        break;
      case 'para':
        out.push(paragraph(s, first));
        first = false;
        break;
      case 'speech':
        out.push(speech(s, ctx));
        first = false;
        break;
      case 'picture':
        out.push(
          figure(
            s.picture,
            ctx.pictureUrl(s.picture.file),
            s.film === undefined ? null : (ctx.film?.(s.film) ?? null),
          ),
        );
        break;
      case 'icons':
        out.push(views(s.icons, ctx));
        break;
      case 'signature':
        out.push(`<p class="on-book__sign${spaceClass(s)}">${escapeHtml(s.text)}</p>`);
        break;
    }
  }
  callbacksBefore(page.segments.length);
  return out.join('');
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];

/** A chapter's number the way the book prints it. */
export function roman(n: number): string {
  let rest = n;
  let out = '';
  for (const [value, digits] of ROMAN) {
    while (rest >= value) {
      out += digits;
      rest -= value;
    }
  }
  return out === '' ? String(n) : out;
}
