import { formatMessage, formatNumber, messages, tribeName } from '@open-northland/i18n';
import type { MatchOutcome } from '@open-northland/sim';
import { button, element, setAttribute, setChildren, setHidden, write } from '@open-northland/ui/parts/dom';
import { formatRoomSpeed } from '../../network/text.js';
import {
  isolated,
  type MatchSession,
  pointsChange,
  type RankedResultModel,
  type RankedResultRow,
  rankedResult,
} from '../../ranked/model.js';
import './ranked.css';

/** How long the points run from the old figure to the new one. */
const COUNT_MS = 1400;

export interface RankedResultDeps {
  readonly nick: string;
  readonly session: () => MatchSession;
  /** Whether the relay is gone for good, and with it whatever its room offered. */
  readonly linkClosed: () => boolean;
  /** The speed the match ran at; null where the room no longer tells. */
  readonly speed: number | null;
  /** The season's name; null until the accounts server told it. */
  readonly season: () => string | null;
  /** A seat's colour as CSS writes it; null for one nobody told. */
  readonly colourOf: (seat: number) => string | null;
  /** Plays the recording of this device, or answers why it cannot; absent where there was no game. */
  readonly watchReplay: (() => Promise<string | null>) | null;
  /** Opens the report of a player of the match; `sent` runs once the server took it. */
  readonly report: (match: string, player: ReportedPlayer, sent: () => void) => void;
}

export interface ReportedPlayer {
  /** The account. */
  readonly id: string;
  readonly name: string;
}

/** A ranked match's part of the result window, while the window is open. */
export interface RankedResultPart {
  /** The two players, their points and what became of them. */
  readonly players: HTMLElement;
  /** What stopped the last press. */
  readonly problem: HTMLElement;
  /** In the order they follow the way out. */
  readonly actions: readonly HTMLElement[];
  /** What is about the opponent, at the end of the row. */
  readonly aside: readonly HTMLElement[];
  readonly speed: string | null;
  title(): string;
  /** The verdict's colour; `undecided` for a match without a winner. */
  outcome(): MatchOutcome;
  /** Who won and why. */
  ending(): string;
  season(): string | null;
  /** The players and their points in one line. */
  score(): string;
  /** Once a frame, or as often as its times should tick. */
  refresh(): void;
  dispose(): void;
}

export interface RankedResultSource {
  open(): RankedResultPart;
}

/** The last result read, for a window drawn once a frame. */
interface LastRead {
  readonly session: MatchSession;
  readonly linkClosed: boolean;
  readonly model: RankedResultModel | null;
}

interface Kept {
  last: LastRead | null;
  counted: string | null;
  reported: string | null;
}

export function rankedResultSource(deps: RankedResultDeps): RankedResultSource {
  /** What outlives a window: the last rows known, as the room takes the players with it, and the match
   *  whose points were counted before the player's eyes and the one whose opponent was reported. */
  const kept: Kept = { last: null, counted: null, reported: null };
  const read = (): RankedResultModel | null => {
    const session = deps.session();
    const linkClosed = deps.linkClosed();
    const { last } = kept;
    if (last !== null && last.session === session && last.linkClosed === linkClosed) return last.model;
    const model = rankedResult(session, deps.nick, linkClosed);
    const was = last?.model ?? null;
    const rows = model?.rows.length === 0 && was?.matchId === model.matchId ? was.rows : model?.rows;
    const next = model === null || rows === undefined ? was : { ...model, rows };
    kept.last = { session, linkClosed, model: next };
    return next;
  };
  return { open: () => openPart(deps, read, kept) };
}

function openPart(
  deps: RankedResultDeps,
  read: () => RankedResultModel | null,
  kept: Kept,
): RankedResultPart {
  const copy = messages().rankedGame.result;
  const ranking = messages().ranking;
  const scope = new AbortController();
  const players = element('div', 'on-ranked-result');
  const problem = element('p', 'on-ranked-problem');
  problem.setAttribute('role', 'status');

  const action = (label: string, run: () => void): HTMLButtonElement => {
    const node = button('on-button');
    node.textContent = label;
    node.addEventListener('click', run, { signal: scope.signal });
    return node;
  };
  const say = (text: string | null): void => {
    write(problem, text ?? '');
    setHidden(problem, text === null);
  };
  say(null);

  const { watchReplay } = deps;
  const replay = action(ranking.replay.watch, () => {
    if (watchReplay === null || replay.disabled) return;
    replay.disabled = true;
    say(null);
    void watchReplay().then((why) => {
      if (scope.signal.aborted) return;
      replay.disabled = false;
      say(why);
    });
  });
  const report = action(ranking.report.open, () => {
    const model = read();
    const opponent = opponentOf(model);
    if (model === null || opponent === undefined) return;
    const { matchId } = model;
    deps.report(matchId, { id: opponent.account, name: opponent.nick }, () => {
      kept.reported = matchId;
    });
  });
  const drawReport = (model: RankedResultModel | null): void => {
    setHidden(report, opponentOf(model) === undefined);
    const sent = model !== null && kept.reported === model.matchId;
    report.disabled = sent;
    write(report, sent ? ranking.report.sent : ranking.report.open);
  };

  const cards = new Map<string, PlayerCard>();
  let drawn: RankedResultModel | null = null;
  let frame: number | null = null;
  const stopCounting = (): void => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
  const drawPlayers = (model: RankedResultModel): void => {
    if (model === drawn) return;
    drawn = model;
    stopCounting();
    const shown = model.rows.map((row) => {
      const card = cards.get(row.nick) ?? playerCard(row, deps.colourOf);
      cards.set(row.nick, card);
      card.update(row, model.note);
      return card;
    });
    setChildren(
      players,
      shown.map((card) => card.element),
    );
    if (shown.length === 0 || model.rows.some((row) => row.after === null)) return;
    // Points that came outdate whatever stood in the way before them.
    say(null);
    const first = kept.counted !== model.matchId;
    kept.counted = model.matchId;
    if (!first || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const startedAt = performance.now();
    const step = (now: number): void => {
      const share = Math.min(1, Math.max(0, (now - startedAt) / COUNT_MS));
      for (const card of shown) card.count(share);
      frame = share < 1 ? requestAnimationFrame(step) : null;
    };
    step(startedAt);
  };

  const refresh = (): void => {
    const model = read();
    if (model !== null) drawPlayers(model);
    drawReport(model);
  };
  refresh();

  return {
    players,
    problem,
    actions: watchReplay === null ? [] : [replay],
    aside: [report],
    speed: deps.speed === null ? null : formatRoomSpeed(deps.speed),
    title() {
      const { matchWonTitle, matchLostTitle } = messages().hud;
      const verdict = read()?.verdict ?? 'noResult';
      return { won: matchWonTitle, lost: matchLostTitle, noResult: copy.noResult, checking: copy.checking }[
        verdict
      ];
    },
    outcome() {
      const verdict = read()?.verdict;
      return verdict === 'won' ? 'victory' : verdict === 'lost' ? 'defeat' : 'undecided';
    },
    ending: () => read()?.sentence ?? '',
    season: deps.season,
    score: () => (read()?.rows ?? []).map(scoreText).join(' · '),
    refresh,
    dispose() {
      scope.abort();
      stopCounting();
    },
  };
}

const opponentOf = (model: RankedResultModel | null): RankedResultRow | undefined =>
  model?.rows.find(({ self }) => !self);

/** Points of a rating, which nobody groups. */
const points = (value: number): string => formatNumber(value, 0, 0, false);

function scoreText({ nick, before, after }: RankedResultRow): string {
  const name = isolated(nick);
  return after === null
    ? `${name} ${points(before.points)}`
    : `${name} ${points(after.points)} (${pointsChange(after.points - before.points)})`;
}

interface PlayerCard {
  readonly element: HTMLElement;
  /** `note` says what becomes of the points until they are counted. */
  update(row: RankedResultRow, note: string | null): void;
  /** Draws the points `share` of the way from the old figure. */
  count(share: number): void;
}

/** One player: the name, the nation, the points with their change, and the place. */
function playerCard(
  { nick, self, seat, nation }: RankedResultRow,
  colourOf: RankedResultDeps['colourOf'],
): PlayerCard {
  const copy = messages().rankedGame.result;
  const box = element('section', 'on-ranked-result__player');
  box.dataset.self = String(self);
  const colour = element('span', 'on-ranked-result__colour');
  const swatch = seat === null ? null : colourOf(seat);
  if (swatch !== null) colour.style.background = swatch;
  const name = element('bdi', 'on-ranked-result__name');
  name.textContent = nick;
  const about = element('span', 'on-ranked-result__about');
  about.textContent = [...(self ? [copy.you] : []), ...(nation === null ? [] : [tribeName(nation)])].join(
    ' · ',
  );
  const who = element('div', 'on-ranked-result__who');
  who.append(name, about);
  const standing = element('p', 'on-ranked-result__standing');
  if (self) standing.setAttribute('role', 'status');
  const figure = element('strong', 'on-ranked-result__points');
  const change = element('span', 'on-ranked-result__change');
  box.append(colour, who, standing, figure, change);

  let from = 0;
  let to = 0;
  return {
    element: box,
    update(row, note) {
      const { before, after } = row;
      from = before.points;
      to = after?.points ?? before.points;
      const difference = to - from;
      write(figure, points(to));
      write(change, after === null ? '' : pointsChange(difference));
      change.dataset.sign = String(Math.sign(difference));
      if (after !== null) setAttribute(figure, 'title', formatMessage(copy.before, { points: points(from) }));
      write(
        standing,
        after === null ? (note ?? '') : [placeText(row), bonusText(after.bonus)].filter(Boolean).join(' · '),
      );
    },
    count: (share) => void write(figure, points(Math.round(from + (to - from) * share))),
  };
}

function bonusText(bonus: number): string {
  return bonus === 0 ? '' : formatMessage(messages().ranking.match.bonus, { points: pointsChange(bonus) });
}

function placeText({ before, after }: RankedResultRow): string {
  const copy = messages().rankedGame.result;
  if (after === null || after.place === null) return '';
  const place = formatNumber(after.place);
  if (before.place === null) return formatMessage(copy.placeNew, { place });
  return before.place === after.place
    ? formatMessage(copy.place, { place })
    : formatMessage(copy.placeMoved, { place, before: formatNumber(before.place) });
}
