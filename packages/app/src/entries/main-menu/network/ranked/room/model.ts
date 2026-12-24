import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import type { RankedSession } from '@open-northland/net-client';
import {
  type CompatibilityIssue,
  compatibilityIssues,
  type RankedRoomView,
  type RankedStake,
  type RoomView,
} from '@open-northland/net-protocol';
import { relayReasonText } from '../../../../../net/relay-reason.js';
import { isolated } from '../../../ranked/format.js';

/** What the two games differ in. While the map is not known, having none is no fault. */
export function rankedIssues(room: RoomView): readonly CompatibilityIssue[] {
  const issues = compatibilityIssues(room.members, room.creator);
  return room.ranked?.mapId === null ? issues.filter((issue) => issue.kind !== 'map') : issues;
}

/** The points a win brings and a loss takes. One that rounds to nothing still says there is a stake. */
export function stakesText({ win, loss }: RankedStake): string {
  const { stakes, lessThanOne } = messages().networkRanked.room;
  const points = (value: number): string =>
    value === 0 ? lessThanOne : formatNumber(value, 0, 0, false, 'exceptZero');
  return formatMessage(stakes, { win: points(win), loss: points(-loss) });
}

/** Why the room is open again, as one sentence. */
export function setbackText({ setback }: RankedRoomView): string {
  if (setback === null) return '';
  const copy = messages().networkRanked.room;
  return setback.code === 'mapLeftPool'
    ? copy.mapLeftPool
    : formatMessage(copy.setback, { reason: relayReasonText(setback) });
}

export interface RankedFooter {
  readonly hint: string;
  /** Null hides the button. */
  readonly ready: { readonly pressed: boolean; readonly disabled: boolean } | null;
}

/** What the player can do now and what the room waits for. `left` is for a match the player is out of, not
 *  one about to open. */
export function rankedFooter(
  room: RoomView,
  { self, opponent }: Pick<RankedSession, 'self' | 'opponent'>,
  connected: boolean,
  left: boolean,
): RankedFooter {
  const copy = messages().networkRanked;
  const ordinary = messages().networkRoom;
  const ranked = room.ranked;
  if (ranked === undefined || self === null) return { hint: '', ready: null };
  if (!connected) return { hint: ordinary.reconnecting, ready: null };
  if (ranked.phase === 'playing' && left) {
    const alone = opponent?.inside === false;
    return { hint: alone ? messages().rankedGame.away.opponentLeft : copy.match.hurry, ready: null };
  }
  if (ranked.phase === 'veto' || ranked.phase === 'decided') return { hint: '', ready: null };
  if (ranked.phase !== 'open') return { hint: copy.room.preparing, ready: null };
  const issues = rankedIssues(room);
  const blocked = issues.length > 0;
  const ready = {
    pressed: self.ready,
    disabled: !self.ready && (opponent === null || blocked || !self.nationsChosen),
  };
  if (opponent === null) return { hint: copy.room.readyAlone, ready };
  // A report still on its way is a check that runs; any other issue is an answer.
  if (blocked) {
    const checking = issues.every((issue) => issue.kind === 'report');
    return { hint: checking ? ordinary.checkFiles : copy.room.gamesDiffer, ready };
  }
  return {
    hint: self.ready
      ? formatMessage(copy.room.waitingReady, { nick: isolated(opponent.name) })
      : copy.room.readyHint,
    ready,
  };
}
