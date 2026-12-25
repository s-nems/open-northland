import { bcp47Tag, formatMessage, formatNumber, messages, pluralForm } from '@open-northland/i18n';
import type { RankedSession } from '@open-northland/net-client';
import {
  type CompatibilityIssue,
  compatibilityIssues,
  type RankedMapChoice,
  type RankedRoomView,
  type RankedStake,
  type RoomView,
} from '@open-northland/net-protocol';
import { opponentGone } from '../../../../../hud/ranked/model.js';
import { compatibilityIssueText, relayReasonText } from '../../../../../net/relay-reason.js';
import { isolated } from '../../../ranked/format.js';

type Plural = Readonly<Record<'one' | 'few' | 'many', string>>;

/** A sentence about `count` maps. */
export function aboutMaps(forms: Plural, count: number): string {
  return formatMessage(pluralForm(count, forms, bcp47Tag()), { count });
}

/** What the two games differ in. While the map is not known, having none is no fault. */
export function rankedIssues(room: RoomView): readonly CompatibilityIssue[] {
  const issues = compatibilityIssues(room.members, room.creator);
  return room.ranked?.mapId === null ? issues.filter((issue) => issue.kind !== 'map') : issues;
}

/** This game lacking the map is the player's to mend, so it is said to them and not of them. */
function issueText(room: RoomView, issue: CompatibilityIssue, nick: string): string {
  if (issue.kind !== 'map' || issue.reason !== 'missing') return compatibilityIssueText(issue);
  const copy = messages().networkRanked.room;
  if (issue.nick === nick) return copy.noMapSelf;
  const name = room.ranked?.players.find((player) => player.nick === issue.nick)?.name ?? issue.nick;
  return formatMessage(copy.noMapOther, { nick: isolated(name) });
}

/** A change of points with its sign, without the gap some languages put in it. */
const signed = (points: number): string => formatNumber(points, 0, 0, false, 'exceptZero');

/** What a win brings and a loss takes, short for the card and as a sentence. A stake that rounds to nothing
 *  is still one. */
export function stakeTexts({ win, loss }: RankedStake) {
  const { stakes, lessThanOne } = messages().networkRanked.room;
  const short = (value: number): string => (value === 0 ? '<1' : signed(value));
  const said = (value: number): string => (value === 0 ? lessThanOne : signed(value));
  return {
    win: short(win),
    loss: short(-loss),
    sentence: formatMessage(stakes, { win: said(win), loss: said(-loss) }),
  };
}

/** Why the room is open again, as one sentence. */
function setbackText({ setback }: RankedRoomView): string {
  if (setback === null) return '';
  const copy = messages().networkRanked.room;
  return setback.code === 'mapLeftPool'
    ? copy.mapLeftPool
    : formatMessage(copy.setback, { reason: relayReasonText(setback) });
}

/** A change the players are told of. */
export interface RulesChange {
  /** The creator's choice, or the settings that every ranked game goes by. */
  readonly what: 'map' | 'speed' | 'settings';
  /** This player changed it. */
  readonly own: boolean;
  /** A readiness went with it. */
  readonly lost: boolean;
}

export const choiceKey = (choice: RankedMapChoice): string => (choice.kind === 'veto' ? '' : choice.mapId);

/** What changed between two views of an open room; null for nothing that a readiness goes by. */
export function changedRule(before: RoomView, after: RoomView): RulesChange['what'] | null {
  if (before.ranked?.phase !== 'open' || after.ranked?.phase !== 'open') return null;
  const { choice } = before.ranked;
  const leftPool = choice.kind === 'map' && !after.ranked.mapPool.includes(choice.mapId);
  if (!leftPool && choiceKey(choice) !== choiceKey(after.ranked.choice)) return 'map';
  // Without another choice the relay puts the map in anew only for other settings, whatever else they change.
  if (before.mapRevision !== after.mapRevision) return 'settings';
  return before.settings.speed === after.settings.speed ? null : 'speed';
}

/** What the room's bar offers beside its words, the main thing last. */
export type BarAction = 'retry' | 'none' | 'ready' | 'confirm' | 'return' | 'hall';

export interface BarOffer {
  readonly action: BarAction;
  readonly label: string;
  readonly primary: boolean;
  readonly disabled: boolean;
}

/** What the room waits for and what the player does next. */
export interface RoomBar {
  readonly title: string;
  readonly detail: string;
  /** The title tells of something that went wrong or another way than the player left it. */
  readonly warns: boolean;
  readonly offers: readonly BarOffer[];
}

export interface RoomMoment {
  readonly room: RoomView;
  readonly session: Pick<RankedSession, 'self' | 'opponent'>;
  readonly nick: string;
  readonly connected: boolean;
  /** For a running match: the player is out of it, and it is not about to open. */
  readonly left: boolean;
  readonly struck: number;
  readonly changed: RulesChange | null;
  /** The name of an opponent who left and whose place is still free. */
  readonly gone: string | null;
}

const NOTHING: RoomBar = { title: '', detail: '', warns: false, offers: [] };

const offer = (action: BarAction, label: string, more: Partial<BarOffer> = {}): BarOffer => ({
  action,
  label,
  primary: false,
  disabled: false,
  ...more,
});

export function roomBar(at: RoomMoment): RoomBar {
  const { ranked } = at.room;
  const copy = messages().networkRanked;
  if (ranked === undefined || at.session.self === null) return NOTHING;
  if (!at.connected) return { ...NOTHING, title: messages().networkRoom.reconnecting, warns: true };
  switch (ranked.phase) {
    case 'open':
      return openBar(at, ranked, at.session.self.ready);
    case 'veto':
      return vetoBar(at, ranked, at.session.self.decided);
    case 'playing':
      if (at.left) return leftBar(at);
      break;
    case 'decided':
      return {
        title: opponentGone(at.session) ?? copy.match.talk,
        detail: copy.match.closes,
        warns: false,
        offers: [offer('hall', copy.match.toHall, { primary: true })],
      };
    default:
      break;
  }
  return {
    title: copy.room.preparing,
    // The start has revealed them.
    detail: ranked.phase === 'playing' ? '' : copy.room.revealNext,
    warns: false,
    offers: [],
  };
}

function openBar(at: RoomMoment, ranked: RankedRoomView, isReady: boolean): RoomBar {
  const copy = messages().networkRanked.room;
  const ordinary = messages().networkRoom;
  const { opponent } = at.session;
  const issues = rankedIssues(at.room);
  // A report still on its way is no fault yet, only something to wait for.
  const faults = issues.filter((issue) => issue.kind !== 'report');
  const ready = offer('ready', isReady ? ordinary.withdrawReady : ordinary.becomeReady, {
    primary: !isReady,
    disabled: !isReady && (opponent === null || issues.length > 0),
  });
  if (faults.length > 0)
    return {
      title: copy.gamesDiffer,
      detail: faults.map((issue) => issueText(at.room, issue, at.nick)).join(' '),
      warns: true,
      offers: [offer('retry', ordinary.retry), ready],
    };
  const next =
    opponent === null
      ? copy.readyAlone
      : issues.length > 0
        ? ordinary.checkFiles
        : ranked.mapId === null && ranked.vetoes > 0
          ? copy.vetoesNext
          : copy.gameNext;
  const say = (title: string, detail = next, warns = false): RoomBar => ({
    title,
    detail,
    warns,
    offers: [ready],
  });
  const setback = setbackText(ranked);
  if (setback !== '') return say(setback, next, true);
  if (opponent === null)
    return say(at.gone === null ? copy.setUp : formatMessage(copy.leaves, { nick: isolated(at.gone) }));
  const nick = isolated(opponent.name);
  if (at.changed?.own === true && !opponent.ready) return say(copy.bothAgain);
  if (at.changed?.own === false && (at.changed.lost || !opponent.ready)) {
    const { mapChanged, speedChanged, settingsChanged, readyAgain } = copy;
    const said = { map: mapChanged, speed: speedChanged, settings: settingsChanged }[at.changed.what];
    return say(
      formatMessage(said, { nick }),
      issues.length > 0 || !at.changed.lost ? next : readyAgain,
      true,
    );
  }
  if (isReady) return say(formatMessage(copy.waitingReady, { nick }));
  return say(opponent.ready ? formatMessage(copy.awaited, { nick }) : copy.readyHint);
}

function vetoBar({ session, struck }: RoomMoment, { vetoes: most }: RankedRoomView, sent: boolean): RoomBar {
  const copy = messages().networkRanked.vetoes;
  if (sent) {
    const nick = isolated(session.opponent?.name ?? '');
    return { ...NOTHING, title: copy.sent, detail: formatMessage(copy.waits, { nick }) };
  }
  const confirm = offer('confirm', copy.confirm, { primary: true, disabled: struck === 0 });
  return {
    title: formatMessage(copy.count, { count: struck, most }),
    detail: copy.timeUp,
    warns: false,
    offers: struck === 0 ? [offer('none', copy.none), confirm] : [confirm],
  };
}

function leftBar({ session }: RoomMoment): RoomBar {
  const { match } = messages().networkRanked;
  return {
    title: match.running,
    detail: session.opponent?.gaveUp === true ? messages().rankedGame.away.opponentLeft : match.hurry,
    warns: false,
    offers: [offer('return', messages().networkRoom.rejoin, { primary: true })],
  };
}
