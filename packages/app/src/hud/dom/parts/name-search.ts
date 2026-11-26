/** Text as a search compares it: lower case without diacritics, so "zolw" finds "Żółw". Locale-independent,
 *  so the host locale cannot change a match; `ł` has no decomposition of its own. */
export const foldText = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[łŁ]/g, 'l').toLowerCase();

/** The query's folded words; none for a blank query. */
export const searchWords = (query: string): readonly string[] => foldText(query).split(/\s+/).filter(Boolean);

/** A text's folded words, split at anything but a letter or a digit. */
export const textWords = (text: string): readonly string[] =>
  foldText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** How a typed word is found among a text's words, best first: at a word's start, by its stem, so a
 *  plural finds the singular, or inside a word, so „tur” finds „holztur”. */
const WORD_FINDS = { start: 3, stem: 2, inside: 1 } as const;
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

// The phrase search finds the typed words together and in order, for the rule list's sentences;
// `wordRank` finds each typed word loose, by a word's start, stem or inside, for names.
/** A run of spaces within one field; a line break parts two fields. */
const SPACES = /[^\S\n]+/g;
const DIGIT = /\d/;

/** Text as a phrase search compares it, a query as well as what it searches: folded as {@link foldText}
 *  folds it, each run of spaces one space. Join several fields with a line break, so no phrase spans two. */
export const foldPhrase = (text: string): string => foldText(text).replace(SPACES, ' ');

/**
 * Where `phrase` first stands in `text`, both as {@link foldPhrase} folds them; a number
 * the phrase starts with starts a number of the text too, so „3” is in „gracz 3” and „gracz 30” but not
 * in „13”. -1 where it does not stand. The phrase's end is a prefix, so a half typed number still finds.
 */
export function phraseAt(text: string, phrase: string): number {
  if (phrase === '') return 0;
  const leadsWithDigit = DIGIT.test(phrase.charAt(0));
  for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1)) {
    if (leadsWithDigit && DIGIT.test(text.charAt(at - 1))) continue;
    return at;
  }
  return -1;
}

/** A space within one field, of which a run folds to one. */
const SPACE = /[^\S\n]/;

/**
 * Where `phrase`, as {@link foldPhrase} folds it, first stands in `text`, in `text`'s own characters;
 * null where it does not.
 */
export function phraseIn(
  text: string,
  phrase: string,
): { readonly start: number; readonly end: number } | null {
  let folded = '';
  /** Per folded character, the original character's start and end. */
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  let spaced = false;
  for (const char of text) {
    const space = SPACE.test(char);
    const made = space ? (spaced ? '' : ' ') : foldText(char);
    spaced = space;
    for (let unit = 0; unit < made.length; unit++) {
      starts.push(at);
      ends.push(at + char.length);
    }
    folded += made;
    at += char.length;
  }
  const found = phraseAt(folded, phrase);
  if (found < 0 || phrase === '') return null;
  const start = starts[found];
  const end = ends[found + phrase.length - 1];
  return start === undefined || end === undefined ? null : { start, end };
}
