/** Text as a search compares it: lower case without diacritics, so "zolw" finds "Żółw". Locale-independent,
 *  so the host locale cannot change a match; `ł` has no decomposition of its own. */
export const foldText = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[łŁ]/g, 'l').toLowerCase();

/** The query's folded words, split at spaces and underscores, so „gate_01” asks what „gate 01” does;
 *  none for a blank query. */
export const searchWords = (query: string): readonly string[] =>
  foldText(query)
    .split(/[\s_]+/)
    .filter(Boolean);

/** A text's folded words, split at anything but a letter or a digit. */
export const textWords = (text: string): readonly string[] =>
  foldText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How a typed word is found among a text's words, best first: at a word's start, by its stem, so a
 *  plural finds the singular, or inside a word, so „tur” finds „holztur”. */
export const WORD_FINDS = { start: 3, stem: 2, inside: 1 } as const;
/** More than the letters any word shares, so the kind of find always outranks them. */
const FIND_SCALE = 1000;
/** A typed word of four letters or more also finds a word that shares it but for its last letter, of
 *  six or more but for its last two („buki” finds „buk”, „bushes” finds „bush”, „skrzynie” finds
 *  „skrzynia”), while „drzwi” leaves „drzewa” alone. */
const STEMS = [
  { from: 6, drops: 2 },
  { from: 4, drops: 1 },
] as const;
/** The shortest typed word found inside another word; a script written without spaces finds from one
 *  letter, as its words run together. */
const INSIDE_FROM = 3;
const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/u;

/**
 * How well the typed word `query`, folded, is found among `words`, folded: the kind of find of
 * {@link WORD_FINDS} first, then the letters it shares with the word; 0 where it is not found.
 */
export function wordRank(words: readonly string[], query: string): number {
  const needed = query.length - (STEMS.find(({ from }) => query.length >= from)?.drops ?? query.length);
  const inside = query.length >= INSIDE_FROM || UNSPACED.test(query);
  let best = 0;
  for (const word of words) {
    let rank = 0;
    if (word.startsWith(query)) rank = WORD_FINDS.start * FIND_SCALE + query.length;
    else {
      let shared = 0;
      while (shared < query.length && word[shared] === query[shared]) shared++;
      if (needed > 0 && shared >= needed) rank = WORD_FINDS.stem * FIND_SCALE + shared;
      else if (inside && word.includes(query)) rank = WORD_FINDS.inside * FIND_SCALE + query.length;
    }
    best = Math.max(best, rank);
  }
  return best;
}

/** The kind of find a {@link wordRank} stands for. */
export const findOf = (rank: number): number => Math.floor(rank / FIND_SCALE);

/** Every typed word found among the text's words by {@link wordRank}. */
export const findsWords = (text: string, query: readonly string[]): boolean => {
  if (query.length === 0) return true;
  const words = textWords(text);
  return query.every((word) => wordRank(words, word) > 0);
};

/** Every word anywhere in the text, in any order ("obronna wiez" finds "Wieża obronna 1"). Join several
 *  fields with a line break: no word holds one, so no match spans two fields. */
export const hasWords = (text: string, words: readonly string[]): boolean => {
  if (words.length === 0) return true;
  const folded = foldText(text);
  return words.every((word) => folded.includes(word));
};

/** The whole query anywhere in the name ("long" finds "Longbow Archer"). */
export const nameContains = (label: string, query: string): boolean =>
  foldText(label).includes(foldText(query).trim());
