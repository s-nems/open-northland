import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RelayClientView } from '@open-northland/net-client';
import type { RankedPhase, RankedPlayerView, RankedRoomView, RoomView } from '@open-northland/net-protocol';
import { exitQuestion, rankedExit, rankedResult } from '../../../../../hud/ranked/model.js';
import type { MenuConfirmCopy } from '../../../confirm.js';
import { node } from '../../../dom.js';
import { isolated } from '../../../ranked/format.js';
import { roomChat } from '../../room/chat.js';
import { button } from '../../room/controls.js';
import type { RoomScreen } from '../../room/types.js';
import { nationCard, rememberedNations, rememberNations } from '../nations.js';
import { actionBar } from './bar.js';
import { type DuelSide, duelCard } from './duel.js';
import { mapCard } from './map-card.js';
import { matchCard } from './match.js';
import { changedRule, type RulesChange, roomBar } from './model.js';
import type { RoomNewsSource } from './news.js';
import { speedCard } from './speed-card.js';
import { rememberedStrikes, rememberStrikes } from './strikes.js';

export type RankedRoomClient = Pick<
  RelayClientView,
  'nick' | 'ranked' | 'say' | 'setReady' | 'setNations' | 'setRankedRules' | 'veto'
>;

export interface RankedRoomDeps {
  readonly client: RankedRoomClient;
  /** Over which region the room is played, in the player's words; empty on a server of one's own. */
  readonly regionLine: () => string;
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
  /** Something the player waited for happened, maybe with this window out of sight. */
  readonly onAttention: () => void;
}

/** The room of a ranked match. Its cards keep their places from the opening to the start: who plays whom, the
 *  maps, the player's nations and the speed, the chat, and under them the bar that says what is next. */
export function mountRankedRoom(deps: RankedRoomDeps): RoomScreen {
  const { client } = deps;
  const copy = messages().networkRanked;
  const ordinary = messages().networkRoom;
  let current: RoomView | null = null;
  let connected = false;
  let phase: RankedPhase | null = null;
  let opponent: RankedPlayerView | null = null;
  let gone: string | null = null;
  let changed: RulesChange | null = null;
  /** The `rulesRevision` the player said to be ready for, until the relay has them so or refuses it. */
  let readyFor: number | null = null;
  let notice = '';

  const element = node('section', 'network-room network-ranked');
  const name = node('bdi', 'network-ranked__name');
  const region = node('span');
  const locked = node('span', 'network-room__badge', messages().network.lockedRoom);
  const identity = node('p', 'network-room__muted network-ranked__identity');
  identity.append(name, region, locked);
  const heading = node('header', 'network-room__heading');
  heading.append(node('h1', '', copy.room.title), identity, button(ordinary.leave, deps.onLeave));

  const duel = duelCard(deps.openProfile);
  const map = mapCard({
    maps: { item: deps.mapItem, title: deps.mapTitle },
    onChoice: (choice) => client.setRankedRules({ choice }),
    onStrike: (struck) => {
      rememberStrikes(struck);
      client.veto(struck);
    },
  });
  const nations = nationCard((next) => {
    rememberNations(next);
    client.setNations(next);
  });
  const speed = speedCard((next) => client.setRankedRules({ speed: next }));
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
    ready: act(sayReady),
    return: act(() => deps.onReturn?.()),
    hall: act(deps.onLeave),
  });
  element.append(heading, body, bar.root);

  const news = deps.news(resync);

  function sayReady(): void {
    const { self, room } = client.ranked;
    if (self === null || room === null) return;
    if (self.ready) client.setReady(false);
    else if (readyFor !== room.rulesRevision) {
      readyFor = room.rulesRevision;
      client.setReady(true, room.rulesRevision);
    }
  }
  /** The nations and the strikes the player last chose, in another room or as the link to this one went. */
  function bringChoices(ranked: RankedRoomView): void {
    const { self } = client.ranked;
    const lastNations = rememberedNations(ranked.nationPool);
    if (!sameChoice(lastNations, self?.nations ?? [])) {
      client.setNations(lastNations);
      nations.chose(lastNations);
    }
    const lastStruck = rememberedStrikes(ranked);
    if (!sameChoice(lastStruck, self?.struck ?? [])) {
      client.veto(lastStruck);
      map.struck(lastStruck);
    }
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
  /** Minds a change that took a readiness away, or that neither player made, until this one is ready. */
  function noteRules(before: RoomView, after: RoomView): void {
    const what = changedRule(before, after);
    const own = what !== 'settings' && after.creator === client.nick;
    /** The change came while the player's word was on its way, so the relay ignored that. */
    const crossed = readyFor !== null && readyFor === before.ranked?.rulesRevision;
    const isReady = client.ranked.self?.ready === true;
    if (isReady) readyFor = null;
    if (!own && what === 'map') flash(map.root);
    else if (!own && what === 'speed') flash(speed.root);
    if (after.ranked?.phase !== 'open' || isReady) changed = null;
    else if (what !== null) {
      const lost =
        crossed ||
        changed?.lost === true ||
        before.ranked?.players.some(({ ready, nick }) => ready && (own || nick === client.nick)) === true;
      if (!lost && what !== 'settings') return;
      changed = { what, own, lost };
      if (!own && lost) deps.onAttention();
    }
  }
  /** Shows what the new phase is about. The keyboard follows only when its place went with the old one. */
  function enter(next: RankedPhase): void {
    const last = phase;
    phase = next;
    const { activeElement } = document;
    // A control that was disabled under the keyboard has already dropped it to the body.
    const lost = activeElement === document.body || main.contains(activeElement) || bar.holds(activeElement);
    if (last === 'open' && next === 'setup') deps.onAttention();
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
    region.textContent = deps.regionLine();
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
    // The clients know the drawn map before the start, to load it. The players learn it with the start: one who
    // did not like it could leave for nothing until then.
    const drawing = ranked.phase === 'setup' && ranked.choice.kind === 'veto' && ranked.mapPool.length > 1;
    const told = drawing ? { ...ranked, mapId: null } : ranked;
    map.update({
      ranked: told,
      struck: self.struck ?? [],
      drawing,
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
      peaceMinutes: deps.peaceMinutes(told.mapId) ?? null,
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
    update(room, online): void {
      const before = current;
      const linked = online && !connected;
      current = room;
      connected = online;
      if (!online) readyFor = null;
      const { ranked } = room;
      if (ranked === undefined) return;
      if (before === null) opponent = client.ranked.opponent;
      else {
        noteRules(before, room);
        noteOpponent(client.ranked.opponent);
      }
      if (ranked.phase === phase) sync();
      else {
        // What was said there was about the phase before.
        notice = '';
        enter(ranked.phase);
      }
      if (linked && ranked.phase === 'open') bringChoices(ranked);
    },
    observeChat: chat.observe,
    showChat: chat.show,
    rejected(of): void {
      if (of === 'setNations') nations.refused();
      else if (of === 'setRankedRules') map.choiceRefused();
      else if (of === 'veto') map.strikesRefused();
      else if (of === 'setReady') readyFor = null;
    },
    handOverRules: () => null,
    showMapChange: () => undefined,
    focusMapChange: () => undefined,
    closePalette: () => false,
    leavePrompt: () => (phase === 'playing' ? givingUp(client) : null),
    notice: showNotice,
    dispose(): void {
      news.dispose();
      current = null;
      element.remove();
    },
  };
}

function sameChoice<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((each) => b.includes(each));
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
