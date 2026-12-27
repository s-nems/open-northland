/** Letters and digits drawn alike in common fonts, by the one that stands for them in a key. Written
 *  after case folding, so `i`, whose capital looks like `l`, folds with it. The database keeps the keys, so a
 *  change here needs a migration that makes them all anew, or players cannot sign in by their name. */
const LOOKALIKES: Readonly<Record<string, string>> = {
  a: 'аα',
  ae: 'æӕ',
  b: 'вьъҍβ',
  bl: 'ы',
  c: 'сҫς',
  d: 'đð',
  e: 'əеәєҽε',
  f: 'ғք',
  g: 'ց',
  h: 'ħнңҥӈӊһђћհη',
  j: 'јյ',
  k: 'ĸкқҝҟҡӄκ',
  l: 'i1łіӏιլւ丨',
  lo: 'ю',
  m: 'мӎμ',
  n: 'ŋпոռν',
  o: '0øоөοօჿ',
  oe: 'œ',
  p: 'þрҏρ',
  q: 'գզ',
  r: 'гґ',
  s: 'ѕտ',
  t: 'ŧтҭτ丅',
  u: 'ս',
  w: 'աω',
  x: 'хҳӽӿχ',
  y: 'уүұγυ丫',
  z: 'ζ',
  '3': 'зҙӡ',
  '6': 'б',
  // One Arabic letter as different keyboards and languages write it.
  ي: 'ىی',
  ك: 'کڪ',
  ه: 'ہھە',
  // Katakana and Chinese characters drawn like another one, and Hiragana's own twin.
  一: 'ー',
  二: 'ニ',
  八: 'ハ',
  匕: 'ヒ',
  厶: 'ム',
  力: 'カ',
  卜: 'ト',
  口: 'ロ囗',
  土: '士',
  夕: 'タ',
  工: 'エ',
  日: '曰',
  末: '未',
  へ: 'ヘ',
};
const STANDS_FOR: ReadonlyMap<string, string> = new Map(
  Object.entries(LOOKALIKES).flatMap(([stands, letters]) =>
    [...letters].map((letter) => [letter, stands] as const),
  ),
);
/** Letters two characters draw together. */
const PAIRS = [
  ['rn', 'm'],
  ['vv', 'w'],
  ['เเ', 'แ'],
  ['ເເ', 'ແ'],
] as const;
/** Accents on Latin, Greek and Cyrillic letters: easy to miss, so they do not tell two names apart. */
const ACCENTS = /[\u0300-\u036f]/g;
const SEPARATOR = /[ _-]/;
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
  return PAIRS.reduce(
    (key, [pair, letter]) => key.replaceAll(pair, letter),
    plain.join('').normalize('NFKC'),
  );
}

/** Names that stand for the people who run the game, for a computer player or for nobody. */
const RESERVED_NAMES = [
  'bot',
  'computer',
  'guest',
  'host',
  'mod',
  // What `match settle` takes in place of a winner.
  'none',
  'official',
  'operator',
  'player',
  'server',
  'staff',
  'support',
  'system',
  'unknown',
  'система',
  '系统',
  '系統',
  // How the game shows a deleted account.
  'deleted',
  'deleted player',
  'usunięty gracz',
  'gelöschter Spieler',
  'удалённый игрок',
  'giocatore eliminato',
  '已删除的玩家',
  '已刪除的玩家',
];
/** Words no name may hold, on their own or with a number behind. */
const RESERVED_WORDS = ['admin', 'northland', 'northlander', 'админ'];
/** Refused anywhere in a name: longer words that no other name holds by chance. */
const RESERVED_PARTS = [
  'open northland',
  'administrator',
  'moderator',
  'administracja',
  'moderacja',
  'администратор',
  'модератор',
  '管理员',
  '管理員',
  '官方',
];
const NUMBER_BEHIND = /\d+$/;

const NAME_KEYS: ReadonlySet<string> = new Set([...RESERVED_NAMES, ...RESERVED_WORDS].map(accountNameKey));
const WORD_KEYS: ReadonlySet<string> = new Set(RESERVED_WORDS.map(accountNameKey));
const PART_KEYS: readonly string[] = RESERVED_PARTS.map(accountNameKey);

/** Whether a name `checkAccountName` passed would speak for the game, in any spelling. */
export function isReservedName(name: string): boolean {
  const key = accountNameKey(name);
  return (
    NAME_KEYS.has(key) ||
    PART_KEYS.some((part) => key.includes(part)) ||
    name.split(SEPARATOR).some((word) => WORD_KEYS.has(accountNameKey(word.replace(NUMBER_BEHIND, ''))))
  );
}
