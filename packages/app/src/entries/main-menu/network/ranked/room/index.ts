import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RelayClientView } from '@open-northland/net-client';
import type {
  RankedPhase,
  RankedPlayerView,
  RankedRoomView,
  RankedRules,
  RoomView,
} from '@open-northland/net-protocol';
import { exitQuestion, rankedExit, rankedResult } from '../../../../../hud/ranked/model.js';
import type { MenuConfirmCopy } from '../../../confirm.js';
import { node } from '../../../dom.js';
import { isolated } from '../../../ranked/format.js';
import { roomChat } from '../../room/chat.js';
import { button } from '../../room/controls.js';
import type { RoomScreen } from '../../room/types.js';
import { nationCard, rememberedNations, rememberNations } from '../nations.js';
import { actionBar } from './bar.js';
import { mapDraw } from './draw.js';
import { type DuelSide, duelCard } from './duel.js';
import { mapCard } from './map-card.js';
import { matchCard } from './match.js';
import { changedRule, type RulesChange, roomBar } from './model.js';
import type { RoomNewsSource } from './news.js';
import { speedCard } from './speed-card.js';
import { vetoes } from './vetoes.js';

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

/** The room of a ranked match. Its cards keep their places from the opening to the start: who plays whom, the
 *  maps, the player's nations and the speed, the chat, and under them the bar that says what is next. */
export function mountRankedRoom(deps: RankedRoomDeps): RankedRoomScreen {
  const { client } = deps;
  const copy = messages().networkRanked;
  const ordinary = messages().networkRoom;
  let current: RoomView | null = null;
  let connected = false;
  let phase: RankedPhase | null = null;
  let opponent: RankedPlayerView | null = null;
  let gone: string | null = null;
  let changed: RulesChange | null = null;
  /** The `rulesRevision` the player said to be ready for, until the relay has them so. */
  let readyFor: number | null = null;
  let notice = '';
  /** As the relay has them, with what the creator changed since: the next change goes out with both. */
  let rules: RankedRules = { choice: { kind: 'veto' }, speed: 1 };
  const decide = (change: Partial<RankedRules>): void => {
    rules = { ...rules, ...change };
    client.setRankedRules(rules);
  };

  const element = node('section', 'network-room network-ranked');
  const name = node('bdi', 'network-ranked__name');
  const server = node('span');
  const locked = node('span', 'network-room__badge', messages().network.lockedRoom);
  const identity = node('p', 'network-room__muted network-ranked__identity');
  identity.append(name, server, locked);
  const heading = node('header', 'network-room__heading');
  heading.append(node('h1', '', copy.room.title), identity, button(ordinary.leave, deps.onLeave));

  const duel = duelCard(deps.openProfile);
  const marks = vetoes({
    send: (struck) => client.veto(struck),
    onChanged: () => resync(),
    onTick: (left) => map.showClock(left),
  });
  const draw = mapDraw(() => {
    resync();
    deps.onRevealed();
  });
  const map = mapCard({
    maps: { item: deps.mapItem, title: deps.mapTitle },
    onChoice: (choice) => decide({ choice }),
    onStrike: marks.toggle,
  });
  const nations = nationCard((next) => {
    rememberNations(next);
    client.setNations(next);
  });
  const speed = speedCard((next) => decide({ speed: next }));
  const terms = node('div', 'network-ranked__terms');
  terms.append(nations.root, speed.root);
  const match = matchCard();
  const main = node('div', 'network-ranked__main');
  main.append(duel.root, map.root, terms, match.root);
  const chat = roomChat({ client, copy: ordinary, room: () => current });
  const body = node('div', 'network-room__body');
  body.append(main, chat.root);
  const act = (action: () => void) => (): void => {
    showNotice('');
    action();
  };
  const bar = actionBar({
    retry: act(deps.onRetryCompatibility),
    none: act(marks.strikeNone),
    skip: act(draw.finish),
    ready: act(sayReady),
    confirm: act(marks.confirm),
    return: act(() => deps.onReturn?.()),
    hall: act(deps.onLeave),
  });
  element.append(heading, body, bar.root);

  const news = deps.news(resync);

  function sayReady(): void {
    const { self, room } = client.ranked;
    if (self === null || room === null) return;
    if (self.ready) client.setReady(false);
    else {
      readyFor = room.rulesRevision;
      client.setReady(true, room.rulesRevision);
    }
  }
  /** Until the player chooses in a room, theirs are the nations of their last ranked game. */
  function bringNations(pool: readonly number[]): void {
    const now = client.ranked.self?.nations ?? [];
    const last = rememberedNations(pool);
    if (last.length !== now.length || last.some((nation) => !now.includes(nation))) client.setNations(last);
  }
  function noteOpponent(next: RankedPlayerView | null): void {
    if (opponent?.account !== next?.account) {
      const { joins, leaves } = copy.room;
      if (opponent !== null) chat.note(formatMessage(leaves, { nick: isolated(opponent.name) }));
      if (next !== null) chat.note(formatMessage(joins, { nick: isolated(next.name) }));
      gone = next === null ? (opponent?.name ?? null) : null;
      changed = null;
      deps.onAttention();
    }
    opponent = next;
  }
  /** Minds a change of the map or the speed that took a readiness away, until the player is ready again. */
  function noteRules(before: RoomView, after: RoomView): void {
    const what = changedRule(before, after);
    const own = after.creator === client.nick;
    /** The change came while the player's word was on its way, so the relay ignored that. */
    const crossed = readyFor !== null && readyFor === before.ranked?.rulesRevision;
    const isReady = client.ranked.self?.ready === true;
    if (isReady) readyFor = null;
    if (what !== null && !own) flash(what === 'map' ? map.root : speed.root);
    if (after.ranked?.phase !== 'open' || isReady) changed = null;
    else if (what !== null) {
      const lost =
        crossed || before.ranked?.players.some(({ ready, nick }) => ready && (own || nick === client.nick));
      if (lost !== true && changed === null) return;
      changed = { what, own };
      if (!own) deps.onAttention();
    }
  }
  /** Shows what the new phase is about. The keyboard follows only when its place went with the old one. */
  function enter(next: RankedPhase, ranked: RankedRoomView): void {
    const last = phase;
    phase = next;
    const { activeElement } = document;
    // A control that was disabled under the keyboard has already dropped it to the body.
    const lost = activeElement === document.body || main.contains(activeElement) || bar.holds(activeElement);
    if (next === 'veto') {
      marks.open(ranked.vetoes);
      deps.onAttention();
    }
    if (next === 'setup' && ranked.choice.kind === 'veto' && last !== null) draw.start();
    else if (next !== 'setup') draw.dispose();
    sync();
    if (!lost || last === null) return;
    if (next === 'open' || next === 'playing') bar.focus();
    else if (next === 'decided') match.focus();
    else map.focus();
  }
  function resync(): void {
    if (current !== null) sync();
  }
  function sync(): void {
    const room = current;
    const ranked = room?.ranked;
    const session = client.ranked;
    const { self } = session;
    if (room === null || ranked === undefined || self === null) return;
    const open = ranked.phase === 'open';
    name.textContent = room.settings.name;
    name.title = room.settings.name;
    server.textContent = deps.serverLine();
    locked.hidden = !room.locked;
    news.follow(open ? { self: self.account, opponent: session.opponent?.account ?? null } : null);

    const over = ranked.phase === 'decided';
    const result = over ? rankedResult(session, client.nick) : null;
    // The session keeps what the match before revealed until this one starts.
    const revealed = over || (ranked.phase === 'playing' && session.decided === null) ? session.reveal : null;
    const nationOf = (player: RankedPlayerView): number | null =>
      revealed?.players.find(({ nick }) => nick === player.nick)?.nation ?? null;
    const sideOf = (player: RankedPlayerView): DuelSide => ({
      player,
      place: news.placeOf(player.account),
      nation: nationOf(player),
      result: result?.rows.find(({ nick }) => nick === player.nick) ?? null,
    });
    duel.update({
      phase: ranked.phase,
      self: sideOf(self),
      opponent: session.opponent === null ? null : sideOf(session.opponent),
      locked: room.locked,
      stake: ranked.stakes?.[self.account] ?? null,
      share: news.share,
      season: open ? news.season : null,
    });
    const host = room.creator === client.nick;
    marks.update(ranked.phase === 'veto' ? session.phaseEndsAt : null, self.decided);
    map.update({
      ranked,
      marks,
      drawing: draw.running,
      host: host ? null : (ranked.players.find(({ nick }) => nick === room.creator)?.name ?? room.creator),
      connected,
    });
    nations.update({
      pool: ranked.nationPool,
      chosen: self.nations ?? [],
      settled: !open,
      drawn: nationOf(self),
      connected,
    });
    speed.update({
      speeds: ranked.speeds,
      speed: room.settings.speed,
      peaceMinutes: deps.peaceMinutes(ranked.mapId) ?? null,
      pick: open && host ? { disabled: !connected } : null,
    });
    main.classList.toggle('is-over', over);
    terms.hidden = over;
    match.root.hidden = !over;
    match.update(result);
    showBar();
    chat.enable(connected);
  }
  function showBar(): void {
    if (current === null) return;
    const state = roomBar({
      room: current,
      session: client.ranked,
      nick: client.nick,
      connected,
      left: deps.onReturn !== null,
      struck: marks.struck.size,
      drawing: draw.running,
      changed,
      gone,
    });
    // On the way into the game a notice tells how far it is, and nothing that went wrong.
    const starting = phase === 'playing' && deps.onReturn === null;
    bar.update(state, connected ? { text: notice, warns: !starting } : null);
  }
  /** The start says so with a notice, after the room was last shown, and brings the nations. */
  function showNotice(text: string): void {
    notice = text;
    resync();
  }

  return {
    element,
    get revealing(): boolean {
      return draw.running;
    },
    update(room, online): void {
      const before = current;
      current = room;
      connected = online;
      const { ranked } = room;
      if (ranked === undefined) return;
      rules = { choice: ranked.choice, speed: room.settings.speed };
      if (before === null) opponent = client.ranked.opponent;
      else {
        noteRules(before, room);
        noteOpponent(client.ranked.opponent);
      }
      if (ranked.phase === phase) sync();
      else {
        // What was said there was about the phase before.
        notice = '';
        enter(ranked.phase, ranked);
      }
      if (before === null && ranked.phase === 'open') bringNations(ranked.nationPool);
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
      marks.dispose();
      draw.dispose();
      current = null;
      element.remove();
    },
  };
}

/** A light over a card the other player changed. */
function flash(card: HTMLElement): void {
  card.classList.remove('is-changed');
  // Read between the two, the layout starts the animation again.
  void card.offsetWidth;
  card.classList.add('is-changed');
}

/** What giving the match up by leaving costs now, as the game itself asks it. */
function givingUp({ ranked }: Pick<RelayClientView, 'ranked'>): MenuConfirmCopy {
  const { title } = messages().rankedGame.exit;
  const question = exitQuestion(rankedExit(ranked));
  return { title, ...question, cancel: messages().network.stay };
}
