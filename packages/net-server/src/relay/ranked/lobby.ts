import { randomUUID } from 'node:crypto';
import {
  type AccountId,
  type ChatLine,
  compatibilityIssues,
  type OfficialStakesAnswer,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_PAUSES,
  RANKED_PLAYERS,
  type RankedMapChoice,
  type RankedPhase,
  type RankedPlayerView,
  type RankedRoomSummary,
  type RankedRoomView,
  type RankedStakes,
  type RankedStanding,
  type RelayReason,
  type RoomSeatSetup,
  type RoomSettings,
  type ServerMessage,
} from '@open-northland/net-protocol';
import type { GameTable } from '../game/referee.js';
import type { Member, Refusal } from '../member.js';
import type { RelayLog } from '../relay-log.js';
import type { SharedSession } from '../room/view.js';
import type { RankedOpening } from './desk.js';
import type { RankedHost, RankedMap, RankedMatchPlayer, RankedSettings } from './host.js';
import { RankedReferee } from './judge/ranked-referee.js';
import type { DecidedMatch } from './results.js';
import { drawMatch, drawn, matchSeats, type RankedSetup, sameSetup, setupFits } from './setup.js';
import { chosenMap, mostVetoes, openTerms, poolMap, rankedRoomSettings, sameTerms } from './terms.js';

/** How long both clients have to load the room's map and send its setup. The files are the game's own
 *  and local, so this covers a slow machine, not a download. */
export const RANKED_SETUP_MS = 60_000;
/** How long the room of a decided match stays for its players to agree on another. */
export const REMATCH_MS = 5 * 60_000;

/** An account let into a ranked room, and the nations it came with. */
export interface RankedEntry {
  readonly standing: RankedStanding;
  readonly nations: readonly number[];
}

/** What the ranked lobby asks of the room around it. */
export interface RankedRoom {
  readonly now: () => number;
  /** Unix epoch milliseconds. */
  readonly wallClock: () => number;
  readonly creator: () => Member | null;
  readonly mapRevision: () => number;
  readonly settings: () => RoomSettings;
  /** Put another map, or none, into the room: every report and readiness clears, and the members see it. */
  readonly play: (settings: RoomSettings) => void;
  /** Start the game on the seats the relay settled, each player on the one it drew. */
  readonly start: (
    settings: RoomSettings,
    seats: readonly RoomSeatSetup[],
    players: ReadonlyMap<Member, RankedMatchPlayer>,
  ) => void;
  /** Show the members where the room stands. */
  readonly changed: () => void;
  readonly decided: (match: DecidedMatch) => void;
  readonly log: RelayLog;
}

/** What opens a room of their own for the two of a decided match. */
export interface RankedRematch {
  readonly opening: RankedOpening;
  readonly creator: Member;
  readonly guest: Member;
  readonly guestEntry: RankedEntry;
}

interface Player extends RankedEntry {
  readonly member: Member;
  /** As the ticket brought it, then as the accounts server last told. */
  standing: RankedStanding;
  /** False for one who left after the start: the match is still between these two. */
  inside: boolean;
  nations: readonly number[];
  /** The maps it struck; null until it sent them. Never shown to anyone, nor logged. */
  vetoes: readonly string[] | null;
  setup: RankedSetup | null;
  /** The player wants another match, and stands so before it; null without a wish. */
  rematch: RankedStanding | null;
}

/** A ranked room around its game: who came, what they chose, the hidden vetoes, the draw and the setup
 *  both clients agree on, and whether they go on after it. The members, their reports and the map stay the
 *  room's. */
export class RankedLobby {
  private phase: RankedPhase = 'open';
  /** In the order they came. */
  private readonly players = new Map<Member, Player>();
  /** The settings the room follows while it is open and keeps from then on. */
  private terms: RankedSettings;
  private choice: RankedMapChoice;
  /** The room's map, once picked or drawn. */
  private map: RankedMap | null;
  private endsAt: number | null = null;
  /** Who plays where and as what, once started. */
  private seated: ReadonlyMap<Member, RankedMatchPlayer> = new Map();
  /** Who judges the match, once started. */
  private judging: RankedReferee | null = null;
  private stakes: RankedStakes | null = null;
  private setback: RelayReason | null = null;

  constructor(
    private readonly name: string,
    choice: RankedMapChoice,
    terms: RankedSettings,
    private readonly host: RankedHost,
    private readonly room: RankedRoom,
  ) {
    this.choice = choice;
    this.terms = terms;
    this.map = chosenMap(terms, choice) ?? null;
  }

  get referee(): RankedReferee | null {
    return this.judging;
  }

  get full(): boolean {
    return this.players.size >= RANKED_PLAYERS;
  }

  /** Whether the match is over: the room only waits for its players to agree on another. */
  get decided(): boolean {
    return this.judging?.over === true;
  }

  /** The member of `account`, while it is in the room. */
  memberOf(account: AccountId): Member | null {
    for (const { member, inside, standing } of this.players.values())
      if (inside && standing.account === account) return member;
    return null;
  }

  /** The account `member` plays as, by the name its ticket gave. */
  standingOf(member: Member): RankedStanding | null {
    return this.players.get(member)?.standing ?? null;
  }

  /** `entry` was checked at the relay's desk; the room shows itself to the newcomer. */
  join(member: Member, entry: RankedEntry): void {
    this.players.set(member, { member, ...entry, inside: true, vetoes: null, setup: null, rematch: null });
    this.unready();
    this.setback = null;
    if (this.full) this.askStakes();
  }

  /** The points of these accounts may have moved, or everybody's without any named. */
  pointsMoved(accounts?: readonly AccountId[]): void {
    if (!this.started && (accounts?.some((account) => this.memberOf(account) !== null) ?? true))
      this.askStakes();
  }

  /** The member is out of the room, whose creator is again somebody inside it. */
  left(member: Member): void {
    const player = this.players.get(member);
    if (player === undefined) return;
    player.inside = false;
    if (this.started) {
      for (const other of this.players.values()) other.rematch = null;
      return;
    }
    this.players.delete(member);
    this.stakes = null;
    if (this.phase === 'open') {
      this.unready();
      this.setback = null;
      this.room.changed();
    } else this.fallBack({ code: 'leftBeforeStart', nick: member.nick });
  }

  setNations(member: Member, nations: readonly number[]): Refusal {
    const player = this.players.get(member);
    if (player === undefined || this.phase !== 'open') return this.phaseRefusal();
    const refusal = nationsRefusal(this.terms, nations);
    if (refusal !== null) return refusal;
    player.nations = nations;
    member.ready = false;
    this.room.changed();
    return null;
  }

  setMap(member: Member, choice: RankedMapChoice): Refusal {
    if (this.phase !== 'open') return this.phaseRefusal();
    if (member !== this.room.creator()) return { code: 'creatorOnly' };
    const map = chosenMap(this.terms, choice);
    if (map === undefined) return choiceRefusal(this.terms, choice);
    if ((map?.mapId ?? null) === (this.map?.mapId ?? null)) return null;
    this.choice = choice;
    this.setback = null;
    this.play(map);
    return null;
  }

  setReady(member: Member, ready: boolean): Refusal {
    const player = this.players.get(member);
    if (player === undefined || this.phase !== 'open') return this.phaseRefusal();
    if (ready) {
      if (!this.full) return { code: 'opponentRequired' };
      const terms = openTerms(this.host, this.room.wallClock());
      if ('code' in terms) return terms;
      if (player.nations.length === 0) return { code: 'nationsRequired' };
      const refusal = this.compatibilityRefusal();
      if (refusal !== null) return refusal;
    }
    if (member.ready === ready) return null;
    member.ready = ready;
    this.setback = null;
    if (this.everyone((each) => each.member.ready)) this.prepare();
    else this.room.changed();
    return null;
  }

  veto(member: Member, maps: readonly string[]): Refusal {
    const player = this.players.get(member);
    if (player === undefined || this.phase !== 'veto') return this.phaseRefusal();
    if (player.vetoes !== null) return { code: 'vetoSent' };
    const most = mostVetoes(this.terms);
    if (maps.length > most) return { code: 'tooManyVetoes', most };
    const stranger = maps.find((mapId) => poolMap(this.terms, mapId) === null);
    if (stranger !== undefined) return { code: 'mapNotInPool', mapId: stranger };
    player.vetoes = maps;
    if (this.everyone((each) => each.vetoes !== null)) this.drawMap();
    else this.room.changed();
    return null;
  }

  /** A setup made for another map than the room's is on its way from before the change, and ignored. */
  submitSetup(member: Member, mapRevision: number, setup: RankedSetup): Refusal {
    const player = this.players.get(member);
    if (mapRevision !== this.room.mapRevision()) return null;
    if (player === undefined || this.phase !== 'setup') return this.phaseRefusal();
    player.setup = { settings: setup.settings, seats: setup.seats };
    this.settle();
    return null;
  }

  /** A member's compatibility report changed. */
  reported(): void {
    if (this.phase === 'setup') this.settle();
  }

  /** How these players stand now, and what the match is worth unless they are no longer the two asked about. */
  setStakes({ stakes, standings }: OfficialStakesAnswer): void {
    const known = [...this.players.values()].filter(
      ({ standing }) => standings[standing.account] !== undefined,
    );
    if (this.started || known.length === 0) return;
    for (const player of known)
      player.standing = { ...player.standing, ...standings[player.standing.account] };
    if (stakes !== null && this.everyone(({ standing }) => stakes[standing.account] !== undefined))
      this.stakes = stakes;
    this.room.changed();
  }

  /** The player wants another match with the same opponent; `ticket` tells how it stands after this one. */
  askRematch(member: Member, ticket: string): Refusal {
    const player = this.players.get(member);
    if (player === undefined || this.phase !== 'decided') return this.rematchRefusal();
    if ([...this.players.values()].some(({ inside }) => !inside)) return { code: 'opponentRequired' };
    const terms = openTerms(this.host, this.room.wallClock());
    if ('code' in terms) return terms;
    const standing = this.host.verifyTicket(ticket);
    if ('code' in standing) return standing;
    if (standing.account !== player.standing.account) return { code: 'ticketInvalid' };
    player.rematch = standing;
    this.room.changed();
    return null;
  }

  withdrawRematch(member: Member): Refusal {
    const player = this.players.get(member);
    if (player === undefined || this.phase !== 'decided') return this.rematchRefusal();
    player.rematch = null;
    this.room.changed();
    return null;
  }

  /** What opens the next room of these two once both want it and both are here; null before. It follows the
   *  settings of the day from there, as any open room does. */
  rematch(): RankedRematch | null {
    if (this.phase !== 'decided') return null;
    const [first, second] = [...this.players.values()].flatMap(({ member, rematch, nations }) =>
      rematch === null || !member.connected ? [] : [{ member, entry: { standing: rematch, nations } }],
    );
    if (first === undefined || second === undefined) return null;
    const { host, terms, choice } = this;
    const settings = rankedRoomSettings(this.name, terms, chosenMap(terms, choice) ?? null);
    return {
      opening: { host, terms, choice, settings, entry: first.entry },
      creator: first.member,
      guest: second.member,
      guestEntry: second.entry,
    };
  }

  /** Why the room closes, or null while it stays. */
  advance(now: number): Refusal {
    if (this.phase === 'open') this.follow();
    if (this.phase === 'playing' && this.decided) {
      this.phase = 'decided';
      this.endsAt = now + REMATCH_MS;
      this.room.changed();
    }
    if (this.endsAt === null || now < this.endsAt) return null;
    if (this.phase === 'decided') return { code: 'rematchTimedOut' };
    if (this.phase === 'veto') this.drawMap();
    else {
      const late = this.waitedFor();
      if (late !== null) this.fallBack({ code: 'setupTimedOut', nick: late.member.nick });
    }
    return null;
  }

  viewFor(viewer: Member): RankedRoomView {
    return {
      phase: this.phase,
      choice: this.choice,
      mapId: this.map?.mapId ?? null,
      mapPool: this.terms.pool.map((map) => map.mapId),
      nationPool: this.terms.nations,
      vetoes: mostVetoes(this.terms),
      endsInMs: this.endsAt === null ? null : Math.max(0, this.endsAt - this.room.now()),
      earlyExitMs: this.judging?.earlyExitMs ?? null,
      players: [...this.players.values()].map(({ member, inside, standing, nations, vetoes, rematch }) => ({
        nick: member.nick,
        inside,
        ...standing,
        ready: this.phase === 'decided' ? rematch !== null : this.phase !== 'open' || member.ready,
        decided: vetoes !== null,
        nationsChosen: nations.length > 0,
        ...this.matchStanding(member),
        ...(member === viewer ? { nations } : {}),
      })),
      stakes: this.stakes,
      setback: this.setback,
    };
  }

  /** The referee of the game the room now starts, played by everybody's `session`; `said` is the room's
   *  chat so far. */
  officiate(table: GameTable, session: SharedSession, said: readonly ChatLine[]): RankedReferee {
    const compatibility = this.room.creator()?.compatibility ?? null;
    if (this.map === null || compatibility === null)
      throw new Error('a ranked game starts on a reported map');
    const players = [...this.seated.values()];
    const match = { matchId: randomUUID(), mapId: this.map.mapId, players, session, compatibility };
    this.judging = new RankedReferee(table, match, this.host, this.room.wallClock, said, this.room.decided);
    return this.judging;
  }

  resign(member: Member): Refusal {
    if (this.judging === null) return { code: 'gameNotStarted' };
    const refusal = this.judging.resign(member);
    // The match may wait for the other one, who has to know that this one gave it up.
    if (refusal === null && !this.decided) this.room.changed();
    return refusal;
  }

  /** What the start reveals; a player hears it again on every return. */
  reveal(): Extract<ServerMessage, { kind: 'rankedStart' }> | null {
    if (this.map === null || this.judging === null) return null;
    return {
      kind: 'rankedStart',
      matchId: this.judging.matchId,
      mapId: this.map.mapId,
      players: [...this.seated.values()].map(({ nick, seat, nation }) => ({ nick, seat, nation })),
    };
  }

  summary(): RankedRoomSummary | null {
    const creator = this.room.creator();
    const player = creator === null ? undefined : this.players.get(creator);
    if (player === undefined) return null;
    const { rating, account } = player.standing;
    return { choice: this.choice, mapId: this.map?.mapId ?? null, rating, account };
  }

  /** What the match still owes the player, before it the whole of it, and whether the player gave it up. */
  private matchStanding(member: Member): Pick<RankedPlayerView, 'pausesLeft' | 'awayLeftMs' | 'gaveUp'> {
    const { judging } = this;
    const seat = this.seated.get(member)?.seat;
    return seat === undefined || judging === null
      ? { pausesLeft: RANKED_PAUSES, awayLeftMs: RANKED_AWAY_ALLOWANCE_MS, gaveUp: false }
      : {
          pausesLeft: judging.pausesLeft(seat),
          awayLeftMs: judging.awayLeftMs(seat),
          gaveUp: judging.gaveUp(seat),
        };
  }

  private get started(): boolean {
    return this.phase === 'playing' || this.phase === 'decided';
  }

  private askStakes(): void {
    const accounts = [...this.players.values()].map(({ standing }) => standing.account);
    if (accounts.length > 0) this.host.stakes(accounts);
  }

  /** An open room plays by the settings of the day; when something of theirs changes, whoever was ready
   *  was ready for something else. */
  private follow(): void {
    const latest = this.host.settings();
    if (latest === null || latest === this.terms) return;
    const before = this.terms;
    this.terms = latest;
    if (sameTerms(before, latest)) return;
    for (const player of this.players.values())
      player.nations = player.nations.filter((nation) => latest.nations.includes(nation));
    const map = chosenMap(latest, this.choice);
    if (map === undefined && this.map !== null) {
      this.setback = { code: 'mapLeftPool', mapId: this.map.mapId };
      this.choice = { kind: 'random' };
    }
    this.play(map ?? null);
  }

  /** Both are ready: on to the vetoes, or straight to the setup when no map is left to choose. */
  private prepare(): void {
    if (this.map !== null) this.awaitSetups();
    else if (mostVetoes(this.terms) === 0) this.drawMap();
    else {
      this.phase = 'veto';
      this.endsAt = this.room.now() + this.terms.vetoMs;
      this.room.changed();
    }
  }

  private drawMap(): void {
    const struck = new Set([...this.players.values()].flatMap(({ vetoes }) => vetoes ?? []));
    for (const player of this.players.values()) player.vetoes = null;
    const map = drawn(
      this.terms.pool.filter(({ mapId }) => !struck.has(mapId)),
      this.host.random,
    );
    this.room.log('ranked map drawn', { map: map.mapId });
    this.awaitSetups(map);
  }

  /** Wait for both setups of the picked map, or of the one just drawn, which is news to the clients. */
  private awaitSetups(drawnMap?: RankedMap): void {
    this.phase = 'setup';
    this.endsAt = this.room.now() + RANKED_SETUP_MS;
    if (drawnMap === undefined) this.room.changed();
    else this.play(drawnMap);
  }

  private settle(): void {
    const { map } = this;
    if (map === null) return;
    // A missing report may still come; any other difference between the clients stays.
    const issue = this.issues().find(({ kind }) => kind !== 'report');
    if (issue !== undefined) {
      this.fallBack({ code: 'incompatible', ...issue });
      return;
    }
    const settings = this.room.settings();
    for (const { member, setup } of this.players.values()) {
      if (setup === null || setupFits(setup, settings, map)) continue;
      this.fallBack({ code: 'setupRefused', nick: member.nick });
      return;
    }
    if (this.waitedFor() !== null) return;
    const [first, second] = [...this.players.values()].flatMap(({ setup }) =>
      setup === null ? [] : [setup],
    );
    if (first === undefined || second === undefined) return;
    if (sameSetup(first, second)) this.start(map, first);
    else this.fallBack({ code: 'setupDiffers' });
  }

  private start(map: RankedMap, setup: RankedSetup): void {
    const players = [...this.players.values()];
    const draw = drawMatch(
      map,
      players.map(({ nations }) => nations),
      this.host.random,
    );
    this.seated = new Map(
      players.flatMap(({ member, standing: { account, name } }, i) => {
        const place = draw.seats[i];
        return place === undefined ? [] : [[member, { account, name, nick: member.nick, ...place }]];
      }),
    );
    this.phase = 'playing';
    this.endsAt = null;
    this.room.start({ ...setup.settings, seed: draw.seed }, matchSeats(setup.seats, draw), this.seated);
  }

  /** Back to `open` with nothing kept of the attempt; both players see why. */
  private fallBack(setback: RelayReason): void {
    this.phase = 'open';
    this.endsAt = null;
    this.setback = setback;
    this.room.log('ranked start failed', { reason: setback });
    for (const player of this.players.values()) {
      player.vetoes = null;
      player.setup = null;
    }
    this.unready();
    if (this.choice.kind === 'random' && this.map !== null) this.play(null);
    else this.room.changed();
  }

  private play(map: RankedMap | null): void {
    this.map = map;
    this.room.play(rankedRoomSettings(this.name, this.terms, map));
  }

  private unready(): void {
    for (const { member } of this.players.values()) member.ready = false;
  }

  /** The first player whose report or setup of the room's map has not come. */
  private waitedFor(): Player | null {
    for (const player of this.players.values())
      if (player.member.compatibility === null || player.setup === null) return player;
    return null;
  }

  private everyone(holds: (player: Player) => boolean): boolean {
    return this.full && [...this.players.values()].every(holds);
  }

  private issues() {
    const creator = this.room.creator();
    return creator === null ? [] : compatibilityIssues([...this.players.keys()], creator.nick);
  }

  /** Until a map is drawn the reports can speak only for the rest of the game. */
  private compatibilityRefusal(): Refusal {
    const issue = this.issues().find(({ kind }) => this.map !== null || kind !== 'map');
    return issue === undefined ? null : { code: 'incompatible', ...issue };
  }

  private rematchRefusal(): RelayReason {
    return { code: this.started ? 'matchUndecided' : 'gameNotStarted' };
  }

  private phaseRefusal(): RelayReason {
    return { code: this.started ? 'gameStarted' : 'rankedPhase' };
  }
}

export function choiceRefusal(terms: RankedSettings, choice: RankedMapChoice): Refusal {
  return choice.kind === 'map' && poolMap(terms, choice.mapId) === null
    ? { code: 'mapNotInPool', mapId: choice.mapId }
    : null;
}

export function nationsRefusal(terms: RankedSettings, nations: readonly number[]): Refusal {
  const nation = nations.find((each) => !terms.nations.includes(each));
  return nation === undefined ? null : { code: 'nationUnavailable', nation };
}
