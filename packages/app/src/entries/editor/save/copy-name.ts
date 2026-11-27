import { LANGUAGES, type Language } from '@open-northland/data';
import { MAX_TITLE_CHARS, type MetaDocument } from '@open-northland/data/map-format';
import { inBin, installedMapStore, loadMapSources } from '../../../content/map-source/index.js';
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
 * The title a copy of a map titled `title` takes among the titles of the listed maps (`taken`), or
 * null when no listed map carries it in every one of its languages, so a name the author gave the
 * copy in any language stays. A copy name is each language's own, the first copy unnumbered and a
 * further one under the lowest number no listed map carries in any language.
 */
export function copyTitle(title: Title, taken: readonly Title[]): Title | null {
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
  const carried = taken.some((names) => languages.every((language) => names[language] === title[language]));
  if (!carried) return null;
  const named = (number: number): [Language, string][] =>
    languages.map((language) => [
      language,
      // A source name's own spaces at its ends stay out of the copy's.
      copyName(language, baseName(language, (title[language] ?? '').trim()), number),
    ]);
  for (let number = FIRST_COPY; ; number++) {
    const candidate = named(number);
    if (candidate.every(([language, name]) => !used.has(key(language, name))))
      return Object.fromEntries(candidate);
  }
}

/** The titles a copy keeps clear of: the names the game lists and those of the maps in the editor's
 *  bin, which may come back; lists the page cannot read name none. */
export async function listedTitles(): Promise<readonly Title[]> {
  const [listed, records] = await Promise.all([
    loadMapSources().catch(() => []),
    installedMapStore()
      ?.list()
      .catch(() => []) ?? [],
  ]);
  const binned = records.filter(inBin).flatMap((record) => record.index.name ?? []);
  return [...listed.flatMap((source) => source.entry.name ?? []), ...binned];
}
