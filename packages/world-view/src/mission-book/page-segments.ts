import type {
  HypertextCallback,
  HypertextParagraph,
  HypertextPicture,
  HypertextUserIcon,
} from '@open-northland/data';
import type { BookBlock, BookParagraph } from '@open-northland/map-format';

/** The author's empty lines before a text segment: none sets it on the very next line, two or more
 *  open a section; one is the book's plain paragraph gap (no mark). */
export type SegmentSpace = 'tight' | 'wide';

/** A paragraph's ink: the page's red and dimmed font palettes. White, drawn for the original's dark
 *  window, and dark read as the book's ink. */
export type SegmentTone = 'red' | 'dimmed';

/**
 * A hypertext page as the book sets it: the flat block stack read into headings, narration, spoken
 * lines, pictures, world views and the author's signature, so the book can typeset them. The reading
 * is this book's approximation; the original stacks the blocks line by line.
 */
export type BookSegment = (
  | {
      readonly kind: 'heading';
      readonly text: string;
      /** A red title, which no original page sets: our variants' solemn section heading. */
      readonly tone?: 'red';
    }
  | {
      readonly kind: 'para';
      readonly text: string;
      readonly align: 'left' | 'center' | 'right' | 'justify';
      readonly tone: SegmentTone | null;
      /** The book page a click opens, for a paragraph that links one. */
      readonly link: string | null;
    }
  | {
      readonly kind: 'speech';
      /** From a "Name: text" line, or the name an editor page states, empty for none; null for a
       *  quote the picture before it introduces. */
      readonly speaker: string | null;
      readonly text: string;
      /** The picture right before a quote, drawn beside it as the speaker's portrait. */
      readonly portrait: HypertextPicture | null;
    }
  | {
      readonly kind: 'picture';
      readonly picture: HypertextPicture;
      /** The film the picture stands for as its poster, by its asset id. */
      readonly film?: string;
    }
  /** User icons of consecutive rows, which the book sets side by side. */
  | { readonly kind: 'icons'; readonly icons: readonly HypertextUserIcon[] }
  | { readonly kind: 'signature'; readonly text: string }
) & { readonly space?: SegmentSpace };

/** An `<onscreencallback>` of the page, standing before segment `before` (after the last when it equals
 *  their count). */
export interface BookCallback {
  readonly before: number;
  readonly args: HypertextCallback['args'];
}

export interface BookPage {
  /** The page's first title line; null for a page the author left untitled, which gets none. */
  readonly title: string | null;
  readonly segments: readonly BookSegment[];
  readonly callbacks: readonly BookCallback[];
  /** The block that set each segment; a quote set beside its picture names the quote's block. */
  readonly from: readonly number[];
  /** The block of the page's first title paragraph, with words or without; null for a page without. */
  readonly titleFrom: number | null;
}

/** A tilde-framed line or a "by …" credit closes a map's page as its author's signature. */
const SIGNATURE = /^(~+.*~+|by\s+\S.*|made by\s+\S.*)$/iu;
const SIGNATURE_TILDES = /^~+\s*|\s*~+$/gu;
/** A speaker is one or two capitalised words before a colon ("Ares:", "Pan Proszak:"). */
const SPEAKER = /^(\p{Lu}[\p{L}'-]{0,20}(?: \p{Lu}[\p{L}'-]{0,20})?):\s+(.+)$/su;
/** The goal, hint and note labels that stand where a speaker's name would, in lower case. From the shipped
 *  maps: each word heads such a line there, or its translation in another language does. */
const LABELS: ReadonlySet<string> = new Set([
  ...['cel', 'goal', 'ziel', 'unser ziel', 'obiettivo', 'цель'],
  ...['wskazówka', 'wskazówki', 'podpowiedź', 'hint', 'hints', 'tip', 'tips', 'tipp', 'tipps', 'ein tipp'],
  ...['подсказка', 'подсказки', 'совет', 'советы', 'suggerimento', 'suggerimenti', 'consiglio', 'indizio'],
  ...['zalecenie', 'recommendation', 'empfehlung', 'рекомендация'],
  ...['uwaga', 'note', 'warning', 'hinweis', 'achtung', 'aber vorsicht', 'beachte', 'bedenke', 'ps'],
  ...['nota', 'attenzione', 'на заметку', 'примечание', 'внимание'],
]);
const QUOTED = /^["„”«»]/u;

/** A quote's words as the book sets them beside its portrait: without the marks around them. */
export function quotedWords(text: string): string {
  return text.trim().replace(QUOTE_MARKS, '');
}

/** `text` as the line the book sets as the author's signature. */
export function signatureLine(text: string): string {
  const words = text.trim();
  return words === '' ? '' : `~~ ${words} ~~`;
}

/** `text` spoken by `speaker`, as the line the book sets as that speaker's words. */
export function spokenLine(speaker: string, text: string): string {
  return `${speaker.trim()}: ${text.trim()}`;
}

const QUOTE_MARKS = /^["„”«»]+|["„”«»]+$/gu;

/** Where a paragraph is set. A page that centres most of its prose was centred as a whole for the
 *  original's narrow sheet, so the book sets its prose flush left; a page that centres a few lines
 *  (captions, a table's entries, links) keeps them centred. */
function alignOf(p: HypertextParagraph, centredPage: boolean): 'left' | 'center' | 'right' | 'justify' {
  if (p.align === 'right' || p.align === 'justify') return p.align;
  if (p.align !== 'center') return 'left';
  return centredPage && p.link === undefined ? 'left' : 'center';
}

/** True when more than half of the page's unlinked prose is centred. */
export function centresProse(blocks: readonly BookBlock[]): boolean {
  let prose = 0;
  let centred = 0;
  for (const b of blocks) {
    if (b.kind !== 'text' || b.style !== 'body' || b.link !== undefined) continue;
    prose++;
    if (b.align === 'center') centred++;
  }
  return centred * 2 > prose;
}

export function pageSegments(blocks: readonly BookBlock[]): BookPage {
  const segments: BookSegment[] = [];
  const callbacks: BookCallback[] = [];
  const from: number[] = [];
  let titleFrom: number | null = null;
  const centredPage = centresProse(blocks);
  let title: string | null = null;
  /** The page's first title paragraph was read, with words or without. */
  let titled = false;
  /** Empty lines since the last block; none counted before the first. */
  let blanks: number | null = null;
  for (const [at, b] of blocks.entries()) {
    // A callback takes no room, so the author's empty lines around it still count as one gap.
    if (b.kind === 'callback') {
      callbacks.push({ before: segments.length, args: b.args });
      continue;
    }
    // A paragraph without words takes no room and breaks no gap: the lines around it still count as
    // one. A first title without words still is the page's title, so no later heading takes its place.
    if (b.kind === 'text' && b.text.trim() === '') {
      if (b.style === 'title' && !titled) titleFrom = at;
      titled ||= b.style === 'title';
      continue;
    }
    const before = blanks;
    blanks = b.kind === 'blank' ? (blanks ?? 0) + b.lines : 0;
    switch (b.kind) {
      case 'blank':
        break;
      case 'picture':
        segments.push({ kind: 'picture', picture: b, ...(b.film === undefined ? {} : { film: b.film }) });
        break;
      case 'icons': {
        const last = segments.at(-1);
        if (last?.kind === 'icons')
          segments[segments.length - 1] = { kind: 'icons', icons: [...last.icons, ...b.icons] };
        else segments.push({ kind: 'icons', icons: b.icons });
        break;
      }
      case 'text':
        if (b.style === 'title' && !titled) {
          title = b.text.trim();
          titled = true;
          titleFrom = at;
        } else textSegment(b, segments, centredPage, segments.length === 0 ? undefined : spaceOf(before));
        break;
    }
    // A block sets at most one segment, and a quote takes over its picture's.
    if (segments.length > from.length || (b.kind === 'text' && titleFrom !== at))
      from[segments.length - 1] = at;
  }
  return { title, segments, callbacks, from, titleFrom };
}

const WIDE_BLANKS = 2;

function spaceOf(blanks: number | null): SegmentSpace | undefined {
  if (blanks === null) return undefined;
  if (blanks === 0) return 'tight';
  return blanks >= WIDE_BLANKS ? 'wide' : undefined;
}

const TONES: Readonly<Record<string, SegmentTone>> = { red: 'red', dimmed: 'dimmed' };

/** Read one paragraph into `segments`; a title line after the page's title is a heading. A paragraph
 *  whose page states its role is set by it, any other read from its words. */
function textSegment(
  p: BookParagraph,
  segments: BookSegment[],
  centredPage: boolean,
  space: SegmentSpace | undefined,
): void {
  const text = p.text.trim();
  if (text === '') return;
  const spaced = space === undefined ? {} : { space };
  if (p.style === 'title') {
    const tone = p.color === 'red' ? { tone: 'red' as const } : {};
    segments.push({ kind: 'heading', text, ...tone, ...spaced });
    return;
  }
  if (p.role === 'signature' || p.role === 'speech') {
    const stated: BookSegment =
      p.role === 'signature'
        ? { kind: 'signature', text }
        : { kind: 'speech', speaker: p.speaker, text, portrait: null };
    segments.push({ ...stated, ...spaced });
    return;
  }
  const guessed = p.role === undefined && p.link === undefined;
  if (guessed && SIGNATURE.test(text)) {
    segments.push({ kind: 'signature', text: text.replace(SIGNATURE_TILDES, ''), ...spaced });
    return;
  }
  const spoken = guessed ? SPEAKER.exec(text) : null;
  if (spoken?.[1] !== undefined && spoken[2] !== undefined && !LABELS.has(spoken[1].toLowerCase())) {
    segments.push({ kind: 'speech', speaker: spoken[1], text: spoken[2].trim(), portrait: null, ...spaced });
    return;
  }
  const last = segments.at(-1);
  // A film's poster stays a film: no quote turns it into a speaker's portrait.
  if (p.link === undefined && QUOTED.test(text) && last?.kind === 'picture' && last.film === undefined) {
    segments[segments.length - 1] = {
      kind: 'speech',
      speaker: null,
      text: quotedWords(text),
      portrait: last.picture,
    };
    return;
  }
  segments.push({
    kind: 'para',
    text,
    align: alignOf(p, centredPage),
    tone: (p.color === undefined ? undefined : TONES[p.color]) ?? null,
    link: p.link ?? null,
    ...spaced,
  });
}

/** Words the table of contents shows for an untitled page, marked apart from a real title. */
const OPENING_WORDS = 5;
const TRAILING_PUNCTUATION = /[.,:;!?]+$/u;

/** The opening words of the page's first narration or speech, or null for a page without text. */
export function openingWords(page: BookPage): string | null {
  for (const s of page.segments) {
    if (s.kind !== 'para' && s.kind !== 'speech') continue;
    const words = s.text.split(/\s+/u).slice(0, OPENING_WORDS).join(' ').replace(TRAILING_PUNCTUATION, '');
    return `${words}…`;
  }
  return null;
}

/** Languages whose titles capitalise only a sentence's first word. Capitals cannot tell a proper name,
 *  so a title that needs one is written in mixed case and kept as written. */
const SENTENCE_CASE_LANGUAGES: ReadonlySet<string> = new Set(['ru']);
const WORD_START = /(^|[\s:(„-])(\p{L})/gu;
const SENTENCE_START = /(^\P{L}*|[.!?]\s+\P{L}*)(\p{L})/gu;

/** A title the corpus wrote in capitals reads in title case, or sentence case where the language uses
 *  it; any other stays as written. */
export function displayTitle(text: string, locale: string): string {
  if (text !== text.toLocaleUpperCase(locale)) return text;
  const language = locale.toLowerCase().split('-')[0] ?? locale;
  const starts = SENTENCE_CASE_LANGUAGES.has(language) ? SENTENCE_START : WORD_START;
  return text
    .toLocaleLowerCase(locale)
    .replace(starts, (_, before: string, letter: string) => before + letter.toLocaleUpperCase(locale));
}
