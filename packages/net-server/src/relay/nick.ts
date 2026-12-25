import { MAX_NICK_LENGTH } from '@open-northland/net-protocol';

/** Stands before the number of a repeated nick. No account name may hold it, so a numbered one is never the
 *  name of another account. */
const NUMBER_MARK = '#';
const NUMBERED = new RegExp(`${NUMBER_MARK}\\d+$`);

/** `nick`, or with the lowest number that `taken` lacks (`Ania`, `Ania#2`); nicks that differ
 *  only in case, compatibility form or invisible characters (`ania`, fullwidth `Ａｎｉａ`, `Ania` with a
 *  variation selector) count as taken too. Look-alike letters of other scripts do not. The number
 *  displaces whole code points, so a nick of astral characters is never cut through a surrogate pair. */
export function uniqueNick(nick: string, taken: Iterable<string>): string {
  const keys = new Set<string>();
  for (const other of taken) keys.add(nickKey(other));
  if (!keys.has(nickKey(nick))) return nick;
  for (let n = 2; ; n++) {
    const candidate = withSuffix(nick, `${NUMBER_MARK}${n}`);
    if (!keys.has(nickKey(candidate))) return candidate;
  }
}

function withSuffix(nick: string, suffix: string): string {
  const points = [...nick];
  let kept = points.length;
  while (kept > 0 && points.slice(0, kept).join('').length + suffix.length > MAX_NICK_LENGTH) kept--;
  return `${points.slice(0, kept).join('')}${suffix}`;
}

/** Whether `nick` is `name`, or what {@link uniqueNick} makes of it for a second player of that name. */
export function goesBy(nick: string, name: string): boolean {
  if (sameNick(nick, name)) return true;
  const [number] = NUMBERED.exec(nick) ?? [];
  return number !== undefined && sameNick(nick, withSuffix(name, number));
}

/** Whether the two nicks count as one, as {@link uniqueNick} compares them. */
export function sameNick(one: string, other: string): boolean {
  return one === other || nickKey(one) === nickKey(other);
}

/** Characters that render as nothing or as blank space; U+2800 is the blank braille pattern. */
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{White_Space}\u2800]/gu;

function nickKey(nick: string): string {
  return nick.normalize('NFKC').replace(INVISIBLE, '').toLowerCase();
}
