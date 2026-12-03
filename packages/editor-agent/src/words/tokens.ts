/** Words that find nearly everything, in a map's rules and in the catalogue, and so are no query. */
export const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'how',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'the',
  'to',
  'when',
  'with',
]);

/** A query word this long or longer also finds the longer words it starts; a word found this long or
 *  longer also finds a query word that adds at most a short ending to it (`soldiers`, `spawned`). Agent
 *  design values. */
const PREFIX_LETTERS = 3;
const STEM_LETTERS = 4;
const ENDING_LETTERS = 2;
/** A word shaped like an id (`r12`, `sq3`) finds only itself, never `r120`. */
const ID_WORD = /^[a-z]+\d+$/;
const PIECES = /[^\p{L}\p{N}]+/u;
const CAMEL = /(\p{Ll}|\p{N})(\p{Lu})/gu;

/** Lower case words of `text` as written: runs of letters and digits. */
export const wordsOf = (text: string): readonly string[] =>
  text
    .split(PIECES)
    .filter((piece) => piece !== '')
    .map((piece) => piece.toLowerCase());

/** Lower case words of `text` with camel case split: `spawnPeople` is `spawn`, `people`. */
export const splitWords = (text: string): readonly string[] => wordsOf(text.replace(CAMEL, '$1 $2'));

/** `text`'s words split and joined: `spawn people` and `spawnPeople` are both `spawnpeople`. */
export const compactWords = (text: string): string => splitWords(text).join('');

/** Whether `word`, a query's, is no stop word. */
export const isKeyword = (word: string): boolean => !STOP_WORDS.has(word);

/** Whether query word `word` finds `token`: the same word, a word it begins, or one whose stem it adds
 *  a short ending to. An id-shaped word finds only itself. */
export function findsWord(word: string, token: string): boolean {
  if (word === token) return true;
  if (ID_WORD.test(word)) return false;
  if (word.length >= PREFIX_LETTERS && token.startsWith(word)) return true;
  return (
    token.length >= STEM_LETTERS && word.length - token.length <= ENDING_LETTERS && word.startsWith(token)
  );
}

/** Whether `word` finds any of `tokens`. */
export const findsAny = (word: string, tokens: Iterable<string>): boolean => {
  for (const token of tokens) if (findsWord(word, token)) return true;
  return false;
};
