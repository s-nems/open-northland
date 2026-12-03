import { isLanguage, type Language, textReadingOrder } from '@open-northland/data';
import type { MapContent } from '@open-northland/editor/model';
import { mapTexts } from '@open-northland/editor/texts';
import { clipText } from '@open-northland/map-format';

type Translations = { readonly [Code in Language]?: string | undefined };

/** A text read in a language: the words and the language they are in. */
export interface ReadText {
  readonly language: Language;
  readonly words: string;
}

/** `text` in `language`, else in the first language a reader of it falls back to. */
export function readText(text: Translations | undefined, language: Language): ReadText | undefined {
  if (text === undefined) return undefined;
  for (const code of textReadingOrder(language)) {
    const words = text[code];
    if (words !== undefined) return { language: code, words };
  }
  return undefined;
}

/** The languages `text` is written in. */
export const writtenIn = (text: Translations): readonly Language[] =>
  Object.keys(text).filter((code): code is Language => isLanguage(code) && text[code] !== undefined);

const SPACES = /\s+/g;
const CLIPPED = '…';

/** `words` on one line, clipped to `max` characters. */
export function oneLine(words: string, max: number): string {
  const flat = words.replace(SPACES, ' ').trim();
  const clipped = clipText(flat, max);
  return clipped === flat ? flat : `${clipped}${CLIPPED}`;
}

/** The languages the map is written in, its main language first. */
export function mapLanguages(map: MapContent): readonly Language[] {
  const main = map.meta.language;
  return [
    main,
    ...mapTexts(map)
      .languages()
      .filter((language) => language !== main),
  ];
}
