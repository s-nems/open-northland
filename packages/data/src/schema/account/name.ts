/** Characters of an account name, as code points after normalizing. `minEastAsian` is for a name of
 *  Chinese characters, kana or Korean syllables alone, where two are a whole word. `maxUnits` counts UTF-16
 *  code units, of which a rare letter takes two: a relay takes no longer nick. */
export const ACCOUNT_NAME_LENGTH = { min: 3, minEastAsian: 2, max: 20, maxUnits: 24 } as const;
/** Code units of a name as typed. Longer text is refused unread: normalizing it could take very long. */
export const MAX_RAW_ACCOUNT_NAME = 100;

/** Why a name cannot be an account name, whoever holds it. */
export const ACCOUNT_NAME_PROBLEMS = [
  'short',
  'long',
  /** A character that is not a letter in everyday use, a digit, a space, `_` or `-`. */
  'characters',
  /** One word written in two scripts, the way to make a name that only looks like another. */
  'mixedScripts',
] as const;
export type AccountNameProblem = (typeof ACCOUNT_NAME_PROBLEMS)[number];

/** Letters of the languages written in Latin script: not the phonetic letters, most of which only look
 *  like others. */
const LATIN =
  'a-zA-Z\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u017f\\u018f\\u0259\\u01a0\\u01a1\\u01af\\u01b0\\u01cd-\\u01dc\\u0218-\\u021b\\u1e00-\\u1e99\\u1e9e\\u1ea0-\\u1ef9';
/** The repetition and length marks words in these scripts are written with; the other modifier letters
 *  mostly look like punctuation. */
const EAST_ASIAN_MARKS = '々ー';
const THAI_MARK = 'ๆ';
/** East Asian names mix these scripts, and Latin letters, within one word. Korean only in whole syllables:
 *  its single letters are circles and strokes that pass for Latin ones. */
const EAST_ASIAN = `\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\uac00-\\ud7a3${EAST_ASIAN_MARKS}`;
/** What one word may be written in, beside digits: the scripts Unicode recommends for identifiers. */
const WRITINGS = [
  `${LATIN}${EAST_ASIAN}`,
  // Greek and Cyrillic without the letters no living language writes.
  '\\u0386-\\u03ce\\u1f00-\\u1fff',
  '\\u0400-\\u045f\\u048a-\\u04ff',
  `\\p{Script=Thai}${THAI_MARK}`,
  ...[
    'Arabic',
    'Armenian',
    'Bengali',
    'Bopomofo',
    'Devanagari',
    'Ethiopic',
    'Georgian',
    'Gujarati',
    'Gurmukhi',
    'Hebrew',
    'Kannada',
    'Khmer',
    'Lao',
    'Malayalam',
    'Myanmar',
    'Oriya',
    'Sinhala',
    'Tamil',
    'Telugu',
    'Thaana',
    'Tibetan',
  ].map((script) => `\\p{Script=${script}}`),
];
const ANY_WRITING = new RegExp(`^[${WRITINGS.join('')}0-9 _-]+$`, 'u');
const ONE_WRITING = WRITINGS.map((letters) => new RegExp(`^[${letters}0-9]+$`, 'u'));
const EAST_ASIAN_ONLY = new RegExp(`^[${EAST_ASIAN}]+$`, 'u');
const WORD_BREAK = /[ _-]+/;

const CHARACTERS = new RegExp(
  `^[\\p{Lu}\\p{Ll}\\p{Lt}\\p{Lo}\\p{M}${EAST_ASIAN_MARKS}${THAI_MARK}0-9 _-]+$`,
  'u',
);
/** Letters and marks that draw nothing, such as the Hangul fillers. */
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;
/** Marks that go on a letter of any script. Real words have them composed into the letter already. */
const LOOSE_MARK = /\p{Script=Inherited}/u;
const MARK_WITHOUT_LETTER = /(?:^|[^\p{L}\p{M}])\p{M}/u;
/** The same mark twice, or more marks on one letter than a syllable of these scripts carries. */
const MARK_PILE = /(\p{M})\1|\p{M}{5}/u;
/** Thai and Lao `am`: normalizing takes it apart and leaves a tone mark in the wrong place. */
const NOT_AM = /[^\u0e33\u0eb3]+/g;

export type AccountNameCheck =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly problem: AccountNameProblem };

/**
 * The name as the server stores it, or why it cannot: compatibility forms such as full-width letters
 * become plain ones, spaces around it go and spaces within it are single. Whether it is reserved or
 * taken only the server knows.
 */
export function checkAccountName(raw: string): AccountNameCheck {
  if (raw.length > MAX_RAW_ACCOUNT_NAME) return { ok: false, problem: 'long' };
  const composed = raw.replace(NOT_AM, (part) => part.normalize('NFKC'));
  const name = composed.trim().replace(/ +/g, ' ');
  const length = [...name].length;
  const min = EAST_ASIAN_ONLY.test(name) ? ACCOUNT_NAME_LENGTH.minEastAsian : ACCOUNT_NAME_LENGTH.min;
  if (length < min) return { ok: false, problem: 'short' };
  if (length > ACCOUNT_NAME_LENGTH.max || name.length > ACCOUNT_NAME_LENGTH.maxUnits)
    return { ok: false, problem: 'long' };
  const words = name.split(WORD_BREAK).filter((word) => word !== '');
  if (
    words.length === 0 ||
    !CHARACTERS.test(name) ||
    !ANY_WRITING.test(name) ||
    INVISIBLE.test(name) ||
    LOOSE_MARK.test(name) ||
    MARK_WITHOUT_LETTER.test(name) ||
    MARK_PILE.test(name)
  ) {
    return { ok: false, problem: 'characters' };
  }
  const oneWriting = words.every((word) => ONE_WRITING.some((writing) => writing.test(word)));
  return oneWriting ? { ok: true, name } : { ok: false, problem: 'mixedScripts' };
}
