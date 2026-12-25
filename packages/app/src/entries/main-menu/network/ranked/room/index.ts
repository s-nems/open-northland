import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RelayClientView } from '@open-northland/net-client';
import type { RankedPhase, RankedPlayerView, RoomView } from '@open-northland/net-protocol';
import { exitQuestion, rankedExit } from '../../../../../hud/ranked/model.js';
import { compatibilityIssueText } from '../../../../../net/relay-reason.js';
import type { MenuConfirmCopy } from '../../../confirm.js';
import { node } from '../../../dom.js';
import { isolated } from '../../../ranked/format.js';
import { roomChat } from '../../room/chat.js';
import { button } from '../../room/controls.js';
import type { RoomScreen } from '../../room/types.js';
import { nationPicker, rememberedNations, rememberNations } from '../nations.js';
import { mapReveal } from './draw.js';
import type { PoolMaps } from './map-tiles.js';
import { matchPanel } from './match.js';
import { rankedFooter, rankedIssues, setbackText } from './model.js';
import type { RoomNewsSource } from './news.js';
import { emptyCard, playerCard } from './players.js';
import { rulesCard } from './rules-card.js';
import { vetoBoard } from './vetoes.js';

export type RankedRoomClient = Pick<
  RelayClientView,
  'nick' | 'ranked' | 'say' | 'setReady' | 'setNations' | 'setRankedRules' | 'veto'
>;

export interface RankedRoomDeps {
  readonly client: RankedRoomClient;
  /** Which official relay the room is on, in the player's words; empty on any other. */
  readonly serverLine: () => string;
  readonly mapItem: (mapId: string) => MapSelectItem | null;
  readonly mapTitle: (mapId: string) => string;
  /** How long the peace on a map lasts, null for one still to be drawn; undefined while not known. */
  readonly peaceMinutes: (mapId: string | null) => number | undefined;
  readonly news: RoomNewsSource;
  readonly openProfile: (account: string) => void;
  readonly onLeave: () => void;
  /** Back into the match, for a player who found it running; null while the screen starts it by itself. */
  readonly onReturn: (() => void) | null;
  readonly onRetryCompatibility: () => void;
  /** The draw has been shown, or skipped. */
  readonly onRevealed: () => void;
  /** Something the player waited for happened, maybe with this window out of sight. */
  readonly onAttention: () => void;
}

export interface RankedRoomScreen extends RoomScreen {
  /** Whether the draw still shows, which the setup waits for. */
  readonly revealing: boolean;
}

/** The room of a ranked match: two players, the map they get and the way to it. */
export function mountRankedRoom(deps: RankedRoomDeps): RankedRoomScreen {
  const { client } = deps;
  const copy = messages().networkRanked;
  const ordinary = messages().networkRoom;
  const maps: PoolMaps = { item: deps.mapItem, title: deps.mapTitle };
  let current: RoomView | null = null;
  let connected = false;
  let phase: RankedPhase | null = null;
  let opponent: RankedPlayerView | null = null;

  const element = node('section', 'network-room network-ranked');
  const title = node('h1');
  const locked = node('span', 'network-room__badge', messages().network.lockedRoom);
  const badge = node('span', 'network-badge', copy.badge);
  const titleLine = node('div', 'network-room__title-line');
  titleLine.append(title, badge, locked);
  const identity = node('p', 'network-room__muted');
  const titleGroup = node('div');
  titleGroup.append(titleLine, identity);
  const heading = node('header', 'network-room__heading');
  heading.append(titleGroup, button(ordinary.leave, deps.onLeave));
  const noticeLine = statusLine();
  const setback = statusLine();
  const newSeason = statusLine();
  const link = statusLine();
  link.textContent = ordinary.reconnecting;

  const checks = node('section', 'network-room__card network-room__checks');
  const issues = node('div', 'network-room__issues');
  issues.setAttribute('role', 'status');
  const retry = button(ordinary.retry, deps.onRetryCompatibility);
  checks.append(node('h3', '', ordinary.compatibility), issues, retry);

  const own = playerCard(true, deps.openProfile);
  const other = playerCard(false, deps.openProfile);
  const empty = emptyCard();
  const nations = nationPicker((next) => {
    rememberNations(next);
    client.setNations(next);
  });
  const nationCard = node('section', 'network-room__card');
  nationCard.append(nations.root);
  const players = node('div', 'network-ranked__pair');
  players.append(own.root, other.root, empty.root);

  const rules = rulesCard({
    nick: client.nick,
    maps,
    peaceMinutes: deps.peaceMinutes,
    onRules: (next) => client.setRankedRules(next),
  });
  const board = vetoBoard({ maps, send: (struck) => client.veto(struck) });
  const reveal = mapReveal(maps, deps.onRevealed);
  const match = matchPanel(client.nick);
  /** What each may still change while the room is open. */
  const choices = node('div', 'network-ranked__pair');
  choices.append(rules.root, nationCard);
  const main = node('div', 'network-ranked__main');
  main.append(players, choices, board.root, reveal.root, match.root);

  const chat = roomChat({ client, copy: ordinary, room: () => current });
  const publicChat = node('p', 'network-room__muted', copy.room.chatPublic);
  chat.root.querySelector('h3')?.after(publicChat);
  const body = node('div', 'network-room__body');
  body.append(main, chat.root);

  const hint = node('p');
  hint.setAttribute('role', 'status');
  const guidance = node('div', 'network-room__guidance');
  guidance.append(hint);
  const ready = button(ordinary.becomeReady, () => client.setReady(client.ranked.self?.ready !== true));
  const back = button(ordinary.rejoin, () => deps.onReturn?.());
  back.classList.add('network-room__button--primary');
  const footer = node('footer', 'network-room__actions');
  footer.append(guidance, board.actions, ready, back);
  element.append(heading, noticeLine, link, newSeason, setback, checks, body, footer);

  const news = deps.news(() => {
    if (current !== null) sync(current);
  });

  /** Until the player chooses in a room, theirs are the nations of their last ranked game. */
  function bringNations(pool: readonly number[]): void {
    const now = client.ranked.self?.nations ?? [];
    const last = rememberedNations(pool);
    if (last.length !== now.length || last.some((nation) => !now.includes(nation))) client.setNations(last);
  }
  function noteOpponent(next: RankedPlayerView | null): void {
    const { joins, leaves } = copy.room;
    if (opponent !== null && opponent.account !== next?.account)
      chat.note(formatMessage(leaves, { nick: isolated(opponent.name) }));
    if (next !== null && opponent?.account !== next.account)
      chat.note(formatMessage(joins, { nick: isolated(next.name) }));
    if (opponent?.account !== next?.account) deps.onAttention();
    opponent = next;
  }
  /** Shows what the new phase is about. The keyboard follows only when its place went with the old one. */
  function enter(next: RankedPhase, room: RoomView): void {
    const last = phase;
    phase = next;
    const { activeElement } = document;
    // A button that was disabled under the keyboard, as a sent veto is, has already dropped it to the body.
    const lost =
      activeElement === document.body || main.contains(activeElement) || footer.contains(activeElement);
    const ranked = room.ranked;
    if (ranked === undefined) return;
    if (next === 'veto') {
      board.open(ranked.mapPool, ranked.vetoes);
      deps.onAttention();
    }
    if (next === 'setup' && ranked.mapId !== null) {
      if (last === 'veto') reveal.draw(ranked.mapId, ranked.mapPool);
      else reveal.show(ranked.mapId);
    }
    choices.hidden = next !== 'open';
    board.root.hidden = next !== 'veto';
    board.actions.hidden = next !== 'veto';
    guidance.hidden = next === 'veto';
    // The match about to open keeps its map on the screen.
    const starting = next === 'playing' && deps.onReturn === null;
    if (starting && last === null && ranked.mapId !== null) reveal.show(ranked.mapId);
    reveal.root.hidden = next !== 'setup' && !starting;
    match.root.hidden = starting || (next !== 'playing' && next !== 'decided');
    if (last !== null && next !== 'open') main.scrollIntoView?.({ block: 'nearest' });
    if (!lost || last === null) return;
    if (next === 'veto') board.focus();
    else if (next === 'setup') reveal.focus();
    else if (next === 'open') ready.focus();
    else match.focus();
  }
  function sync(room: RoomView): void {
    const { ranked } = room;
    const session = client.ranked;
    const { self } = session;
    if (ranked === undefined || self === null) return;
    title.textContent = room.settings.name;
    locked.hidden = !room.locked;
    identity.textContent = deps.serverLine();
    link.hidden = connected;
    setback.textContent = setbackText(ranked);
    setback.hidden = setback.textContent === '';
    const open = ranked.phase === 'open';
    news.follow(open ? { self: self.account, opponent: session.opponent?.account ?? null } : null);
    const { season } = news;
    newSeason.hidden = !open || season === null;
    if (season !== null)
      newSeason.textContent = formatMessage(copy.room.newSeason, { season: isolated(season) });

    const stake = (player: RankedPlayerView) => ranked.stakes?.[player.account] ?? null;
    own.update(self, ranked.phase, stake(self), news.share);
    nations.update(ranked.nationPool, self.nations ?? [], !connected);
    other.root.hidden = session.opponent === null;
    empty.root.hidden = session.opponent !== null;
    empty.update(room.locked);
    if (session.opponent !== null) other.update(session.opponent, ranked.phase, stake(session.opponent));

    rules.update(room, connected);
    board.update(session.phaseEndsAt, self.decided);
    match.update(session);

    const known = ranked.phase === 'open' ? rankedIssues(room) : [];
    issues.replaceChildren(...known.map((issue) => node('p', '', issueText(room, issue))));
    // A report still on its way is no fault yet, only something to wait for.
    checks.hidden = known.every((issue) => issue.kind === 'report');
    retry.disabled = !connected;

    const at = rankedFooter(room, session, connected, deps.onReturn !== null);
    hint.textContent = at.hint;
    ready.hidden = at.ready === null;
    ready.disabled = at.ready?.disabled ?? true;
    ready.textContent = at.ready?.pressed === true ? ordinary.withdrawReady : ordinary.becomeReady;
    ready.setAttribute('aria-pressed', String(at.ready?.pressed === true));
    ready.classList.toggle('network-room__button--primary', at.ready?.pressed !== true);
    back.hidden = ranked.phase !== 'playing' || deps.onReturn === null;
    back.disabled = !connected;
    footer.hidden = ranked.phase === 'decided';
    chat.enable(connected);
  }
  /** This game lacking the map is the player's to mend, so it is said to them and not of them. */
  function issueText(room: RoomView, issue: ReturnType<typeof rankedIssues>[number]): string {
    if (issue.kind !== 'map' || issue.reason !== 'missing') return compatibilityIssueText(issue);
    if (issue.nick === client.nick) return copy.room.noMapSelf;
    const name = room.ranked?.players.find((player) => player.nick === issue.nick)?.name ?? issue.nick;
    return formatMessage(copy.room.noMapOther, { nick: isolated(name) });
  }

  return {
    element,
    get revealing(): boolean {
      return reveal.running;
    },
    update(room, online): void {
      const first = current === null;
      current = room;
      connected = online;
      const next = room.ranked?.phase;
      if (next === undefined) return;
      if (first) opponent = client.ranked.opponent;
      else noteOpponent(client.ranked.opponent);
      if (next !== phase) {
        // What was said there was about the phase before.
        showNotice('');
        enter(next, room);
      }
      if (first && next === 'open' && room.ranked !== undefined) bringNations(room.ranked.nationPool);
      sync(room);
    },
    observeChat: chat.observe,
    showChat: chat.show,
    rejected: () => undefined,
    handOverRules: () => null,
    showMapChange: () => undefined,
    focusMapChange: () => undefined,
    closePalette: () => false,
    leavePrompt: () => (phase === 'playing' ? givingUp(client) : null),
    notice: showNotice,
    dispose(): void {
      news.dispose();
      board.dispose();
      reveal.dispose();
      current = null;
      element.remove();
    },
  };

  function showNotice(text: string): void {
    noticeLine.textContent = text;
    noticeLine.hidden = text === '';
  }
}

function statusLine(): HTMLElement {
  const line = node('p', 'network-room__notice');
  line.setAttribute('role', 'status');
  line.hidden = true;
  return line;
}

/** What giving the match up by leaving costs now, as the game itself asks it. */
function givingUp({ ranked }: Pick<RelayClientView, 'ranked'>): MenuConfirmCopy {
  const { title } = messages().rankedGame.exit;
  const question = exitQuestion(rankedExit(ranked));
  return { title, ...question, cancel: messages().network.stay };
}
