import { formatMessage, formatNumber, messages } from '@open-northland/i18n';

/** Words a ranked match is told in, inside the game and in the menu. */

/** A text of any script between names or numbers of another keeps to itself (first strong isolate). */
export const isolated = (text: string): string => `\u2068${text}\u2069`;

/** Points won or lost, with their sign and without the gap some languages put in it. */
export const signedPoints = (points: number): string => formatNumber(points, 0, 0, false, 'exceptZero');

/** What of a change of points came whatever the result; null without any. */
export function bonusText(bonus: number | null): string | null {
  if (bonus === null || bonus === 0) return null;
  return formatMessage(messages().ranking.match.bonus, { points: signedPoints(bonus) });
}
