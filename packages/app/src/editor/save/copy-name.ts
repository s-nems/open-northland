import { inBin, installedMapStore, loadMapSources } from '@open-northland/content/map-source/index';
import { LANGUAGES, type Language } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { clipText, MAX_TITLE_CHARS, type MetaDocument } from '@open-northland/map-format';
import { copiedFrom } from '../../i18n/editor/index.js';

type Title = MetaDocument['title'];

/** The number of the first copy of a name, which its copy name leaves out. */
const FIRST_COPY = 1;

const templatesOf = (language: Language): readonly string[] => {
  const { first, numbered } = messages(language).mapCatalogue.copyName;
  return [first, numbered];
};

/** The copy name `language` gives `name` as copy `number`, its end cut where the format's title
 *  would not hold it. */
function copyName(language: Language, name: string, number: number): string {
  const { first, numbered } = messages(language).mapCatalogue.copyName;
  const pattern = number === FIRST_COPY ? first : numbered;
  const room = MAX_TITLE_CHARS - formatMessage(pattern, { name: '', number }).length;
  return formatMessage(pattern, { name: clipText(name, room), number });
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
      copyName(language, copiedFrom(templatesOf(language), (title[language] ?? '').trim()), number),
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
