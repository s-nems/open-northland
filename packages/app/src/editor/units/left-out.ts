import type { LeftOut } from '@open-northland/editor/objects';
import { bcp47Tag, countText, formatMessage } from '@open-northland/i18n';
import { type EditorMessages, joinSentences } from '../../i18n/editor/index.js';

/** What pasted copies of units left out, as sentences: the links to units not copied with them and the
 *  groups, by kind, in the stage's own `links` words, the names the originals keep, then what belonged
 *  to a seat the map no longer has; empty where they left out nothing. */
export function leftOutText(
  links: EditorMessages['terrain']['region']['left'],
  left: LeftOut,
  shell: Pick<EditorMessages['shell'], 'sentenceJoint' | 'listJoiner' | 'leftOut'>,
): string {
  const words = shell.leftOut;
  const parts = (['homes', 'crews', 'families', 'groups'] as const).flatMap((part) =>
    left[part] === 0 ? [] : [formatMessage(words.parts[part], { count: left[part] })],
  );
  const count = left.homes + left.crews + left.families + left.groups;
  return joinSentences(shell, [
    ...(count === 0 ? [] : [countText(links, count, bcp47Tag(), { list: parts.join(shell.listJoiner) })]),
    ...(left.names === 0 ? [] : [countText(words.names, left.names)]),
    ...(left.seatless === 0 ? [] : [formatMessage(words.seatless, { count: left.seatless })]),
    ...(left.unowned === 0 ? [] : [formatMessage(words.unowned, { count: left.unowned })]),
  ]);
}
