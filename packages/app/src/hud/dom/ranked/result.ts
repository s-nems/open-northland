import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import type { RankedSession } from '@open-northland/net-client';
import { MAX_CHAT_LENGTH } from '@open-northland/net-protocol';
import type { MatchOutcome } from '@open-northland/sim';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import {
  isolated,
  pointsChange,
  type RankedResultModel,
  type RankedResultRow,
  rankedRematch,
  rankedResult,
  shortTime,
} from '../../ranked/model.js';
import './ranked.css';

/** How long the points run from the old figure to the new one. */
const COUNT_MS = 1400;
/** The chat lines the window keeps in view. */
const CHAT_LINES = 30;

export interface RankedResultDeps {
  readonly nick: string;
  readonly session: () => RankedSession;
  /** The session's clock. */
  readonly now: () => number;
  /** Whether the relay is gone for good, and with it whatever its room offered. */
  readonly linkClosed: () => boolean;
  readonly chat: () => readonly { readonly from: string; readonly text: string }[];
  readonly say: (text: string) => void;
  /** `ask` proves the player's account to the relay again and answers, in a sentence, why it could not;
   *  null when it asked, or the player thought better of it. */
  readonly rematch: { ask(): Promise<string | null>; withdraw(): void };
  /** Plays the recording of this device, or answers why it cannot; absent where there was no game. */
  readonly watchReplay: (() => Promise<string | null>) | null;
  readonly openRanking: () => void;
  readonly openProfile: (account: string) => void;
  /** The match's page, where a player is reported. */
  readonly openMatch: (match: string) => void;
}

/** A ranked match's part of the result window, while the window is open. */
export interface RankedResultPart {
  readonly element: HTMLElement;
  /** In the order they stand, the first one the window's own. */
  readonly actions: readonly HTMLButtonElement[];
  title(): string;
  /** The verdict's colour and crest; `undecided` for a match without a winner. */
  outcome(): MatchOutcome;
  /** Once a frame, or as often as its times should tick. */
  refresh(): void;
  dispose(): void;
}

export interface RankedResultSource {
  open(): RankedResultPart;
}

export function rankedResultSource(deps: RankedResultDeps): RankedResultSource {
  /** What outlives a window: the last rows known, as the room takes the players with it, and the match
   *  whose points were counted before the player's eyes. */
  const kept: { model: RankedResultModel | null; counted: string | null } = { model: null, counted: null };
  const read = (): RankedResultModel | null => {
    const model = rankedResult(deps.session(), deps.nick);
    if (model === null) return kept.model;
    const last = kept.model;
    const rows = model.rows.length === 0 && last?.matchId === model.matchId ? last.rows : model.rows;
    kept.model = { ...model, rows };
    return kept.model;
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
  const root = element('div', 'on-ranked-result');
  const sentence = element('p', 'on-ranked-result__sentence');
  const rows = element('div', 'on-ranked-result__rows');
  const note = element('p', 'on-ranked-result__note');
  const rematchLine = element('p', 'on-ranked-result__rematch');
  const problem = element('p', 'on-ranked-result__problem');
  for (const spoken of [sentence, note, problem]) spoken.setAttribute('role', 'status');
  problem.hidden = true;
  const chat = chatPart(deps, scope.signal);
  root.append(sentence, rows, note, rematchLine, problem, chat.element);

  const action = (label: string, glyph: string, run: () => void): HTMLButtonElement => {
    const node = button('on-button', glyph);
    const name = element('span', '');
    name.textContent = label;
    node.append(name);
    node.addEventListener('click', run, { signal: scope.signal });
    return node;
  };
  const say = (text: string | null): void => {
    problem.textContent = text ?? '';
    problem.hidden = text === null;
  };

  let asking = false;
  const rematchButton = action(copy.rematch, GLYPH.replay, () => {
    const { rematch } = deps;
    if (asking) return;
    const state = rankedRematch(deps.session(), deps.now(), deps.linkClosed());
    if (state.kind !== 'open') return;
    say(null);
    if (state.asked) {
      rematch.withdraw();
      return;
    }
    asking = true;
    refresh();
    void rematch.ask().then((why) => {
      asking = false;
      if (scope.signal.aborted) return;
      say(why);
      refresh();
    });
  });
  const replay = action(ranking.replay.watch, GLYPH.next, () => {
    if (deps.watchReplay === null || replay.disabled) return;
    replay.disabled = true;
    say(null);
    void deps.watchReplay().then((why) => {
      if (scope.signal.aborted) return;
      replay.disabled = false;
      say(why);
    });
  });
  const table = action(ranking.title, GLYPH.crown, deps.openRanking);
  const report = action(ranking.report.open, GLYPH.pen, () => {
    const model = read();
    if (model !== null) deps.openMatch(model.matchId);
  });
  const rematchName = rematchButton.querySelector('span');

  let drawn = '';
  let frame: number | null = null;
  const stopCounting = (): void => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
  const drawRows = (model: RankedResultModel): void => {
    const key = JSON.stringify([model.matchId, model.rows]);
    if (key === drawn) return;
    // Points that came outdate whatever stood in the way before them.
    if (drawn !== '') say(null);
    drawn = key;
    stopCounting();
    const drawnRows = model.rows.map((row) => resultRow(row, deps.openProfile, scope.signal));
    rows.replaceChildren(...drawnRows.map((row) => row.element));
    if (model.rows.length === 0 || model.rows.some((row) => row.after === null)) return;
    const first = kept.counted !== model.matchId;
    kept.counted = model.matchId;
    if (!first || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const startedAt = performance.now();
    const step = (now: number): void => {
      const share = Math.min(1, Math.max(0, (now - startedAt) / COUNT_MS));
      for (const row of drawnRows) row.count(share);
      frame = share < 1 ? requestAnimationFrame(step) : null;
    };
    step(startedAt);
  };

  const refresh = (): void => {
    const model = read();
    if (model === null) return;
    write(sentence, model.sentence);
    drawRows(model);
    write(note, model.note ?? '');
    setHidden(note, model.note === null);
    drawRematch();
    chat.refresh();
  };
  const drawRematch = (): void => {
    const state = rankedRematch(deps.session(), deps.now(), deps.linkClosed());
    const open = state.kind === 'open' ? state : null;
    rematchButton.disabled = open === null || asking;
    if (rematchName !== null) write(rematchName, open?.asked === true ? copy.withdraw : copy.rematch);
    const opponent = deps.session().opponent?.nick ?? '';
    const lines =
      state.kind === 'closed'
        ? [copy.closed]
        : state.kind === 'gone'
          ? [formatMessage(copy.gone, { nick: isolated(state.nick) })]
          : [
              state.wanted !== null
                ? formatMessage(copy.wanted, { nick: isolated(state.wanted) })
                : state.asked
                  ? formatMessage(copy.asked, { nick: isolated(opponent) })
                  : null,
              formatMessage(copy.closes, { time: shortTime(state.seconds) }),
            ];
    write(rematchLine, lines.filter((line) => line !== null).join(' '));
    rematchLine.dataset.wanted = String(open !== null && open.wanted !== null);
  };
  refresh();

  return {
    element: root,
    actions: [rematchButton, ...(deps.watchReplay === null ? [] : [replay]), table, report],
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
    refresh,
    dispose() {
      scope.abort();
      stopCounting();
    },
  };
}

/** Points of a rating, which nobody groups. */
const points = (value: number): string => formatNumber(value, 0, 0, false);

/** One player: the name opens the profile, then the place and the points. `count` draws the points
 *  `share` of the way from the old figure. */
function resultRow(
  row: RankedResultRow,
  openProfile: (account: string) => void,
  signal: AbortSignal,
): { readonly element: HTMLElement; count(share: number): void } {
  const copy = messages().rankedGame.result;
  const box = element('div', 'on-ranked-result__row');
  box.dataset.self = String(row.self);
  const name = button('on-ranked-result__name');
  const nick = element('bdi', '');
  nick.textContent = row.nick;
  name.append(nick);
  if (row.self) {
    const you = element('span', 'on-ranked-result__you');
    you.textContent = copy.you;
    name.append(' ', you);
  }
  name.setAttribute('aria-label', formatMessage(copy.profile, { nick: isolated(row.nick) }));
  name.addEventListener('click', () => openProfile(row.account), { signal });
  const place = element('span', 'on-ranked-result__place');
  place.textContent = placeText(row);
  const figure = element('strong', 'on-ranked-result__points');
  const change = element('span', 'on-ranked-result__change');
  const { before, after } = row;
  const end = after?.points ?? before.points;
  figure.textContent = points(end);
  if (after !== null) {
    const difference = after.points - before.points;
    change.textContent = pointsChange(difference);
    change.dataset.sign = String(Math.sign(difference));
    figure.title = formatMessage(copy.before, { points: points(before.points) });
  }
  box.append(name, place, figure, change);
  return {
    element: box,
    count: (share) => void write(figure, points(Math.round(before.points + (end - before.points) * share))),
  };
}

function placeText({ before, after }: RankedResultRow): string {
  const copy = messages().rankedGame.result;
  if (after === null || after.place === null) return '';
  const place = formatNumber(after.place);
  if (before.place === null) return formatMessage(copy.placeNew, { place });
  return before.place === after.place
    ? formatMessage(copy.place, { place })
    : formatMessage(copy.placeMoved, { before: formatNumber(before.place), after: place });
}

/** The room's chat, which goes on after the match. Nobody hears it once the room closed. */
function chatPart(deps: RankedResultDeps, signal: AbortSignal) {
  const { result, chatPublic } = messages().rankedGame;
  const { chatPlaceholder } = messages().net;
  const root = element('form', 'on-ranked-chat');
  const log = element('div', 'on-ranked-chat__log');
  log.setAttribute('role', 'log');
  log.setAttribute('aria-label', result.chat);
  log.tabIndex = 0;
  const input = element('input', 'on-ranked-chat__input');
  input.type = 'text';
  quietTextField(input);
  input.maxLength = MAX_CHAT_LENGTH;
  input.placeholder = chatPlaceholder;
  input.setAttribute('aria-label', chatPlaceholder);
  input.title = chatPublic;
  root.append(log, input);
  root.addEventListener(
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
  let shown: readonly unknown[] | null = null;
  /** The newest line is still to be scrolled to. */
  let behind = false;
  const draw = (lines: ReturnType<RankedResultDeps['chat']>): void => {
    if (lines === shown) return;
    // An emptied log is the next room's: what was said here stays readable.
    if (lines.length === 0 && shown !== null) return;
    shown = lines;
    behind = true;
    log.replaceChildren(
      ...lines.slice(-CHAT_LINES).map(({ from, text }) => {
        const line = element('p', 'on-ranked-chat__line');
        const who = element('b', '');
        who.textContent = from;
        line.append(who, ' ', text);
        return line;
      }),
    );
    log.hidden = lines.length === 0;
  };
  return {
    element: root,
    refresh() {
      const open = deps.session().room !== null && !deps.linkClosed();
      if (input.disabled === open) input.disabled = !open;
      draw(deps.chat());
      // The first lines are drawn before the window shows, and what does not show does not scroll.
      if (!behind || log.clientHeight === 0) return;
      behind = false;
      log.scrollTop = log.scrollHeight;
    },
  };
}
