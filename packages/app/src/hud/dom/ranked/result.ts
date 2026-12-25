import { formatMessage, formatNumber, messages, tribeName } from '@open-northland/i18n';
import { MAX_CHAT_LENGTH } from '@open-northland/net-protocol';
import type { MatchOutcome } from '@open-northland/sim';
import { button, element, setAttribute, setChildren, setHidden, write } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { formatRoomSpeed } from '../../network/text.js';
import {
  isolated,
  type MatchSession,
  opponentGone,
  pointsChange,
  type RankedResultModel,
  type RankedResultRow,
  rankedResult,
} from '../../ranked/model.js';
import './ranked.css';

/** How long the points run from the old figure to the new one. */
const COUNT_MS = 1400;
/** The chat lines the window keeps in view. */
const CHAT_LINES = 30;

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
  readonly chat: () => readonly { readonly from: string; readonly text: string }[];
  readonly say: (text: string) => void;
  /** Plays the recording of this device, or answers why it cannot; absent where there was no game. */
  readonly watchReplay: (() => Promise<string | null>) | null;
  readonly openRanking: () => void;
  readonly openProfile: (account: string) => void;
  /** The match's page, where a player is reported. */
  readonly openMatch: (match: string) => void;
}

/** A ranked match's part of the result window, while the window is open. */
export interface RankedResultPart {
  /** The two players, their points and what became of them. */
  readonly players: HTMLElement;
  /** What the players wrote, and what stopped the last press. */
  readonly words: HTMLElement;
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

export function rankedResultSource(deps: RankedResultDeps): RankedResultSource {
  /** What outlives a window: the last rows known, as the room takes the players with it, and the match
   *  whose points were counted before the player's eyes. */
  const kept: { last: LastRead | null; counted: string | null } = { last: null, counted: null };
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
  kept: { counted: string | null },
): RankedResultPart {
  const copy = messages().rankedGame.result;
  const ranking = messages().ranking;
  const scope = new AbortController();
  const players = element('div', 'on-ranked-result');
  const words = element('div', 'on-ranked-words');
  const problem = element('p', 'on-ranked-words__problem');
  problem.setAttribute('role', 'status');
  const chat = chatPart(deps, scope.signal);
  words.append(chat.log, problem);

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
  const table = action(ranking.title, deps.openRanking);
  const report = action(ranking.report.open, () => {
    const model = read();
    if (model !== null) deps.openMatch(model.matchId);
  });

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
      const card = cards.get(row.nick) ?? playerCard(row, deps, scope.signal);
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
    chat.refresh();
  };
  refresh();

  return {
    players,
    words,
    actions: [...(watchReplay === null ? [] : [replay]), table],
    aside: [...chat.reply, report],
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

/** One player: the name, which opens the profile, the nation, the points with their change, and the place. */
function playerCard(
  { nick, account, self, seat, nation }: RankedResultRow,
  { colourOf, openProfile }: RankedResultDeps,
  signal: AbortSignal,
): PlayerCard {
  const copy = messages().rankedGame.result;
  const box = element('section', 'on-ranked-result__player');
  box.dataset.self = String(self);
  const colour = element('span', 'on-ranked-result__colour');
  const swatch = seat === null ? null : colourOf(seat);
  if (swatch !== null) colour.style.background = swatch;
  const name = button('on-ranked-result__name');
  const bare = element('bdi', '');
  bare.textContent = nick;
  name.append(bare);
  name.setAttribute('aria-label', formatMessage(copy.profile, { nick: isolated(nick) }));
  name.addEventListener('click', () => openProfile(account), { signal });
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
      write(standing, after === null ? (note ?? '') : placeText(row));
    },
    count: (share) => void write(figure, points(Math.round(from + (to - from) * share))),
  };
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

/** The room's chat, which goes on after the match. Nobody hears it once the opponent left or the room closed. */
function chatPart(deps: RankedResultDeps, signal: AbortSignal) {
  const { result } = messages().rankedGame;
  const log = element('div', 'on-ranked-words__log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', result.chat);
  log.tabIndex = 0;
  const form = element('form', 'on-ranked-reply');
  const input = element('input', 'on-ranked-reply__input');
  input.type = 'text';
  quietTextField(input);
  input.maxLength = MAX_CHAT_LENGTH;
  form.append(input);
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (text === '') return;
      deps.say(text);
      input.value = '';
    },
    { signal },
  );
  form.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || input.value === '') return;
      // Words begun are given up first, the window with the next press.
      event.preventDefault();
      event.stopPropagation();
      input.value = '';
    },
    { signal },
  );
  const gone = element('p', 'on-ranked-reply__gone');
  gone.setAttribute('role', 'status');
  let shown: readonly unknown[] | null = null;
  /** The newest line is still to be scrolled to. */
  let behind = false;
  const draw = (lines: ReturnType<RankedResultDeps['chat']>): void => {
    if (lines === shown) return;
    // The room closed and took its chat with it: what was said stays readable.
    if (lines.length === 0 && shown !== null) return;
    shown = lines;
    behind = true;
    log.replaceChildren(
      ...lines.slice(-CHAT_LINES).map(({ from, text }) => {
        const line = element('p', '');
        const who = element('b', '');
        who.textContent = from;
        line.append(who, ' ', text);
        return line;
      }),
    );
    setHidden(log, lines.length === 0);
  };
  return {
    log,
    reply: [form, gone],
    refresh() {
      const session = deps.session();
      const { room, opponent } = session;
      const open = room !== null && opponent?.inside === true && !deps.linkClosed();
      setHidden(form, !open);
      if (opponent !== null) {
        const label = formatMessage(result.write, { nick: isolated(opponent.nick) });
        setAttribute(input, 'placeholder', label);
        setAttribute(input, 'aria-label', label);
      }
      const left = opponentGone(session);
      write(gone, left ?? '');
      setHidden(gone, left === null);
      draw(deps.chat());
      // The first lines are drawn before the window shows, and what does not show does not scroll.
      if (!behind || log.clientHeight === 0) return;
      behind = false;
      log.scrollTop = log.scrollHeight;
    },
  };
}
