import { LANGUAGES, type Language } from '@open-northland/data';
import { MAX_TITLE_CHARS, type MetaDocument } from '@open-northland/data/map-format';
import { formatMessage, messages } from '../../../i18n/index.js';

type Title = MetaDocument['title'];

/** The number of the first copy of a name, which its copy name leaves out. */
const FIRST_COPY = 1;

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const escaped = (text: string): string => text.replace(REGEX_SPECIAL, '\\$&');

/** `name` without the copy name `language` gave it, so a copy of a copy is numbered, not nested. */
function baseName(language: Language, name: string): string {
  const { first, numbered } = messages(language).mapCatalogue.copyName;
  for (const pattern of [first, numbered]) {
    const shape = escaped(pattern).replace(escaped('{name}'), '(.+)').replace(escaped('{number}'), '\\d+');
    const base = new RegExp(`^${shape}$`, 'u').exec(name)?.[1];
    if (base !== undefined) return base;
  }
  return name;
}

/** `text` cut to at most `room` UTF-16 units, the length the format counts, never inside a pair. */
function cut(text: string, room: number): string {
  let kept = '';
  for (const char of text) {
    if (kept.length + char.length > room) break;
    kept += char;
  }
  return kept;
}

/** The copy name `language` gives `name` as copy `number`, its end cut where the format's title
 *  would not hold it. */
function copyName(language: Language, name: string, number: number): string {
  const { first, numbered } = messages(language).mapCatalogue.copyName;
  const pattern = number === FIRST_COPY ? first : numbered;
  const room = MAX_TITLE_CHARS - formatMessage(pattern, { name: '', number }).length;
  return formatMessage(pattern, { name: cut(name, room), number });
}

/**
 * The title a copy of a map titled `title` takes: each language's own copy name, the first copy
 * unnumbered and a further one under the lowest number no title in `taken` carries in any of the
 * title's languages.
 */
export function copyTitle(title: Title, taken: readonly Title[]): Title {
  const languages = LANGUAGES.filter((language) => title[language] !== undefined);
  const key = (language: Language, name: string): string => `${language}:${name}`;
  const used = new Set(
    taken.flatMap((names) =>
      languages.flatMap((language) => {
        const name = names[language];
        return name === undefined ? [] : [key(language, name)];
      }),
    ),
  );
  const named = (number: number): [Language, string][] =>
    languages.map((language) => [
      language,
      copyName(language, baseName(language, title[language] ?? ''), number),
    ]);
  for (let number = FIRST_COPY; ; number++) {
    const candidate = named(number);
    if (candidate.every(([language, name]) => !used.has(key(language, name))))
      return Object.fromEntries(candidate);
  }
}
