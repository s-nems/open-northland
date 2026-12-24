/** Letters and digits drawn alike in common fonts, by the one that stands for them in a key. Written
 *  after case folding, so `i`, whose capital looks like `l`, folds with it. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  a: 'аα',
  ae: 'æӕ',
  b: 'вьъβ',
  bl: 'ы',
  c: 'сҫς',
  d: 'đðԁ',
  e: 'əеәєҽε',
  f: 'ғ',
  g: 'ց',
  h: 'ħнңһђћհη',
  j: 'јϳյ',
  k: 'ĸкқҝκ',
  l: 'i1łіӏι丨',
  lo: 'ю',
  m: 'мμ',
  n: 'ŋпոν',
  o: '0øоөѳοօ',
  oe: 'œ',
  p: 'þрρ',
  q: 'ԛզ',
  r: 'гґ',
  s: 'ѕ',
  t: 'ŧтτ',
  u: 'ս',
  v: 'ѵ',
  w: 'ԝω',
  x: 'хҳχ',
  y: 'уүұγυ',
  z: 'ζ',
  '3': 'зҙ',
  '6': 'б',
  // The same letter of two keyboards.
  ي: 'ىی',
  ك: 'ک',
  // Katakana drawn like Chinese characters, and Hiragana's own twin.
  一: 'ー',
  二: 'ニ',
  八: 'ハ',
  力: 'カ',
  卜: 'ト',
  口: 'ロ囗',
  夕: 'タ',
  工: 'エ',
  へ: 'ヘ',
};
const STANDS_FOR: ReadonlyMap<string, string> = new Map(
  Object.entries(LOOKALIKES).flatMap(([stands, letters]) =>
    [...letters].map((letter) => [letter, stands] as const),
  ),
);
/** Accents on Latin, Greek and Cyrillic letters: easy to miss, so they do not tell two names apart. */
const ACCENTS = /[\u0300-\u036f]/g;
const SEPARATORS = /[ _-]/g;

/**
 * What an account name is compared by: two names with the same key count as the same name. The key folds
 * case, accents, separators and letters that look alike. It takes a name `checkAccountName` passed.
 */
export function accountNameKey(name: string): string {
  // Separators go first, because lower case writes a capital sigma differently at the end of a word.
  const letters = name.normalize('NFKD').replace(ACCENTS, '').replace(SEPARATORS, '');
  // Upper case unites `ß` with `ss` and dotless `ı` with `i`; the capital `ẞ` first needs its lower case.
  const folded = letters.toLowerCase().toUpperCase().toLowerCase();
  const plain = [...folded].map((letter) => STANDS_FOR.get(letter) ?? letter);
  return plain.join('').normalize('NFKC').replaceAll('rn', 'm').replaceAll('vv', 'w');
}

/** Names that stand for the game or the people who run it, or for nobody. */
const RESERVED_NAMES = [
  'admin',
  'administrator',
  'bot',
  'computer',
  'deleted',
  'deleted player',
  'guest',
  'host',
  'mod',
  'moderator',
  'northland',
  'northlander',
  'null',
  'official',
  'operator',
  'player',
  'server',
  'staff',
  'support',
  'system',
  'undefined',
  'unknown',
  'usunięty gracz',
  'админ',
  'администратор',
  'модератор',
  'система',
  '官方',
  '管理员',
  '管理員',
  '系统',
  '系統',
];
/** Refused anywhere in a name: longer words that no other name holds by chance. */
const RESERVED_PARTS = ['open northland', 'administrator', 'moderator', '管理员', '管理員', '官方'];

const RESERVED_KEYS: ReadonlySet<string> = new Set(RESERVED_NAMES.map(accountNameKey));
const RESERVED_KEY_PARTS: readonly string[] = RESERVED_PARTS.map(accountNameKey);

export function isReservedKey(key: string): boolean {
  return RESERVED_KEYS.has(key) || RESERVED_KEY_PARTS.some((part) => key.includes(part));
}
