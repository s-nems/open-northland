/** A query word this long or longer also finds the longer words it starts. An agent design value. */
const PREFIX_LETTERS = 3;
/** Words that find nearly everything and so are no query. */
const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'at',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'when',
  'with',
]);
/** A word shaped like an id (`r12`, `sq3`) finds only itself, never `r120`. */
const ID_WORD = /^[a-z]+\d+$/;

/** Lower case words of `text`, camel case split and also whole: `spawnPeople` is `spawn`, `people` and
 *  `spawnpeople`. */
export function wordsOf(text: string): readonly string[] {
  const words = new Set<string>();
  for (const piece of text.split(/[^\p{L}\p{N}]+/u)) {
    if (piece === '') continue;
    words.add(piece.toLowerCase());
    for (const part of piece.replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2').split(' '))
      words.add(part.toLowerCase());
  }
  return [...words];
}

/** The words of a query an agent wrote, stop words left out. */
export const queryWords = (query: string): readonly string[] =>
  wordsOf(query).filter((word) => !STOP_WORDS.has(word));

/** How many of `query`'s words `haystack`'s words hold. */
export function matchedWords(query: readonly string[], haystack: ReadonlySet<string>): number {
  let matched = 0;
  for (const word of query) {
    if (haystack.has(word)) matched++;
    else if (word.length >= PREFIX_LETTERS && !ID_WORD.test(word)) {
      for (const each of haystack) {
        if (each.startsWith(word)) {
          matched++;
          break;
        }
      }
    }
  }
  return matched;
}
