import type { LeftOut } from '@open-northland/editor/objects';
import { type EditorMessages, joinSentences } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../i18n/index.js';

/** The words that say what pasted copies of units left out, in a stage's own terms. */
export type LeftOutWords = Pick<
  EditorMessages['terrain']['region'],
  'left' | 'leftParts' | 'leftJoint' | 'namesLeft' | 'seatless' | 'unowned'
>;

/** What pasted copies of units left out, as sentences: the links to units not copied with them and the
 *  groups, by kind, the names the originals keep, then what belonged to a seat the map no longer has;
 *  empty where they left out nothing. */
export function leftOutText(
  words: LeftOutWords,
  left: LeftOut,
  shell: Pick<EditorMessages['shell'], 'sentenceJoint'>,
): string {
  const parts = (['homes', 'crews', 'families', 'groups'] as const).flatMap((part) =>
    left[part] === 0 ? [] : [formatMessage(words.leftParts[part], { count: left[part] })],
  );
  const count = left.homes + left.crews + left.families + left.groups;
  return joinSentences(shell, [
    ...(count === 0
      ? []
      : [
          formatMessage(pluralForm(count, words.left, bcp47Tag()), {
            count,
            list: parts.join(words.leftJoint),
          }),
        ]),
    ...(left.names === 0
      ? []
      : [formatMessage(pluralForm(left.names, words.namesLeft, bcp47Tag()), { count: left.names })]),
    ...(left.seatless === 0 ? [] : [formatMessage(words.seatless, { count: left.seatless })]),
    ...(left.unowned === 0 ? [] : [formatMessage(words.unowned, { count: left.unowned })]),
  ]);
}
