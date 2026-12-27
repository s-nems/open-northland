import { randomUUID } from 'node:crypto';
import {
  type AccountId,
  type ChatLine,
  compatibilityIssues,
  type OfficialMap,
  type OfficialSettings,
  type OfficialStakesAnswer,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_PAUSES,
  RANKED_PLAYERS,
  type RankedMapChoice,
  type RankedPhase,
  type RankedPlayerView,
  type RankedRoomSummary,
  type RankedRoomView,
  type RankedRules,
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
import type { RankedHost, RankedMatchPlayer } from './host.js';
import { RankedReferee } from './judge/ranked-referee.js';
import type { DecidedMatch } from './results.js';
import { drawMatch, drawn, matchSeats, type RankedSetup, sameSetup, setupFits } from './setup.js';
import { mostVetoes, openTerms, poolMap, rankedRoomSettings, sameTerms } from './terms.js';

/** How long both clients have to load the room's map and send its setup. The files are the game's own
 *  and local, so this covers a slow machine, not a download. */
export const RANKED_SETUP_MS = 60_000;
/** How long the room of a decided match stays for its players' chat. */
export const DECIDED_ROOM_MS = 5 * 60_000;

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
  /** Play the room's map by other settings: the reports made for it stand. */
  readonly retune: (settings: RoomSettings) => void;
  /** Start the game on the seats the relay settled, each player on the one it drew. */
  readonly start: (
    settings: RoomSettings,
    seats: readonly RoomSeatSetup[],
    players: ReadonlyMap<Member, RankedMatchPlayer>,
  ) => void;
  /** Show the members where the room stands. */
  readonly changed: () => void;
  /** Show it to `member` alone: the news is nothing the other one may hear of. */
  readonly changedFor: (member: Member) => void;
  readonly decided: (match: DecidedMatch) => void;
  readonly log: RelayLog;
}

interface Player {
  readonly member: Member;
  /** As the ticket brought it, then as the accounts server last told. */
  standing: RankedStanding;
  /** False for one who left after the start: the match is still between these two. */
  inside: boolean;
  /** What its nation is drawn from, never empty. */
  nations: readonly number[];
  /** The maps it strikes, shown to nobody else and never logged. */
  struck: readonly string[];
  setup: RankedSetup | null;
}

/** A ranked room around its game: who came, what they chose, in secret or not, the draw and the setup
 *  both clients agree on. The members, their reports and the map stay the room's. */
export class RankedLobby {
  private phase: RankedPhase = 'open';
  /** In the order they came. */
  private readonly players = new Map<Member, Player>();
  /** The settings the room follows while it is open and keeps from then on. */
  private terms: OfficialSettings;
  private choice: RankedMapChoice = { kind: 'veto' };
  /** The room's map, once picked or drawn. */
  private map: OfficialMap | null = null;
  private speed: number;
  /** As `RankedRoomView.rulesRevision`. */
  private rulesRevision = 0;
  /** When the setup runs out, or the room of a decided match closes. */
  private endsAt: number | null = null;
  /** Who plays where and as what, once started. */
  private seated: ReadonlyMap<Member, RankedMatchPlayer> = new Map();
  /** Who judges the match, once started. */
  private judging: RankedReferee | null = null;
  private stakes: RankedStakes | null = null;
  private setback: RelayReason | null = null;

  constructor(
    private readonly name: string,
    terms: OfficialSettings,
    private readonly host: RankedHost,
    private readonly room: RankedRoom,
  ) {
    this.terms = terms;
    this.speed = terms.speeds[0];
  }

  get referee(): RankedReferee | null {
    return this.judging;
  }

  get full(): boolean {
    return this.players.size >= RANKED_PLAYERS;
  }

  /** Whether the match is over: the room only stays for the chat. */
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

  /** `standing` was checked at the relay's desk; the room shows itself to the newcomer, who plays any nation
   *  and strikes no map until it chooses. */
  join(member: Member, standing: RankedStanding): void {
    const { nations } = this.terms;
    this.players.set(member, { member, standing, nations, inside: true, struck: [], setup: null });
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
    if (this.started) return;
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
    const stranger = nations.find((nation) => !this.terms.nations.includes(nation));
    if (stranger !== undefined) return { code: 'nationUnavailable', nation: stranger };
    player.nations = nations;
    this.choseInSecret(member);
    return null;
  }

  /** The maps `member` strikes from now on. A picked map leaves them kept and without effect. */
  veto(member: Member, maps: readonly string[]): Refusal {
    const player = this.players.get(member);
    if (player === undefined || this.phase !== 'open') return this.phaseRefusal();
    const most = mostVetoes(this.terms);
    if (maps.length > most) return { code: 'tooManyVetoes', most };
    const stranger = maps.find((mapId) => poolMap(this.terms, mapId) === null);
    if (stranger !== undefined) return { code: 'mapNotInPool', mapId: stranger };
    player.struck = maps;
    this.choseInSecret(member);
    return null;
  }

  setRules(member: Member, { choice = this.choice, speed = this.speed }: Partial<RankedRules>): Refusal {
    if (this.phase !== 'open') return this.phaseRefusal();
    if (member !== this.room.creator()) return { code: 'creatorOnly' };
    const map = choice.kind === 'veto' ? null : poolMap(this.terms, choice.mapId);
    if (choice.kind === 'map' && map === null) return { code: 'mapNotInPool', mapId: choice.mapId };
    if (!this.terms.speeds.includes(speed)) return { code: 'speedUnavailable' };
    const sameMap = map?.mapId === this.map?.mapId;
    if (sameMap && speed === this.speed) return null;
    this.choice = choice;
    this.speed = speed;
    this.setback = null;
    if (sameMap) {
      this.unready();
      this.room.retune(this.settingsOn(map));
    } else this.play(map);
    return null;
  }

  /** Whoever was ready for the room as it was before `rulesRevision` moved on has not seen what it became,
   *  and that word is ignored. */
  setReady(member: Member, ready: boolean, rulesRevision: number | undefined): Refusal {
    const player = this.players.get(member);
    if (player === undefined || this.phase !== 'open') return this.phaseRefusal();
    if (ready) {
      if (rulesRevision !== this.rulesRevision) return null;
      if (!this.full) return { code: 'opponentRequired' };
      const terms = openTerms(this.host, this.room.wallClock());
      if ('code' in terms) return terms;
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

  /** Why the room closes, or null while it stays. */
  advance(now: number): Refusal {
    if (this.phase === 'open') this.follow();
    if (this.phase === 'playing' && this.decided) {
      this.phase = 'decided';
      this.endsAt = now + DECIDED_ROOM_MS;
      this.room.changed();
    }
    if (this.endsAt === null || now < this.endsAt) return null;
    if (this.phase === 'decided') return { code: 'matchRoomClosed' };
    const late = this.waitedFor();
    if (late !== null) this.fallBack({ code: 'setupTimedOut', nick: late.member.nick });
    return null;
  }

  viewFor(viewer: Member): RankedRoomView {
    return {
      phase: this.phase,
      choice: this.choice,
      rulesRevision: this.rulesRevision,
      mapId: this.map?.mapId ?? null,
      mapPool: this.terms.pool.map((map) => map.mapId),
      speeds: this.terms.speeds,
      nationPool: this.terms.nations,
      vetoes: mostVetoes(this.terms),
      players: [...this.players.values()].map(({ member, inside, standing, nations, struck }) => ({
        nick: member.nick,
        inside,
        ...standing,
        ready: this.phase !== 'open' || member.ready,
        ...this.matchStanding(member),
        ...(member === viewer ? { nations, struck } : {}),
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
    return { choice: this.choice, speed: this.speed, rating, account };
  }

  /** The room's world as the hall lists it: a drawn map is for the two players alone until they play on it. */
  get listedWorld(): RoomSettings['world'] {
    const hidden = this.choice.kind === 'veto' && !this.started;
    return this.settingsOn(hidden ? null : this.map).world;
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
    for (const player of this.players.values()) {
      const kept = player.nations.filter((nation) => latest.nations.includes(nation));
      player.nations = kept.length > 0 ? kept : latest.nations;
      player.struck = player.struck
        .filter((mapId) => poolMap(latest, mapId) !== null)
        .slice(0, mostVetoes(latest));
    }
    if (!latest.speeds.includes(this.speed)) this.speed = latest.speeds[0];
    const map = this.choice.kind === 'veto' ? null : poolMap(latest, this.choice.mapId);
    if (this.choice.kind === 'map' && map === null) {
      this.setback = { code: 'mapLeftPool', mapId: this.choice.mapId };
      this.choice = { kind: 'veto' };
    }
    this.play(map);
  }

  /** `member` chose what the other one learns nothing of but the readiness that goes with it. */
  private choseInSecret(member: Member): void {
    if (member.ready) {
      member.ready = false;
      this.room.changed();
    } else this.room.changedFor(member);
  }

  /** Both are ready: wait for their setups of the picked map, or of one drawn now from those nobody struck. */
  private prepare(): void {
    this.phase = 'setup';
    this.endsAt = this.room.now() + RANKED_SETUP_MS;
    if (this.map === null) this.play(this.drawMap());
    else this.room.changed();
  }

  private drawMap(): OfficialMap {
    const struck = new Set([...this.players.values()].flatMap((player) => player.struck));
    const map = drawn(
      this.terms.pool.filter(({ mapId }) => !struck.has(mapId)),
      this.host.random,
    );
    this.room.log('ranked map drawn', { map: map.mapId });
    return map;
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

  private start(map: OfficialMap, setup: RankedSetup): void {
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

  /** Back to `open` with every choice as it was and nobody ready; both players see why. */
  private fallBack(setback: RelayReason): void {
    this.phase = 'open';
    this.endsAt = null;
    this.setback = setback;
    this.room.log('ranked start failed', { reason: setback });
    for (const player of this.players.values()) player.setup = null;
    if (this.choice.kind === 'veto' && this.map !== null) this.play(null);
    else {
      this.unready();
      this.room.changed();
    }
  }

  private play(map: OfficialMap | null): void {
    this.map = map;
    this.unready();
    this.room.play(this.settingsOn(map));
  }

  private settingsOn(map: OfficialMap | null): RoomSettings {
    return rankedRoomSettings(this.name, this.speed, map);
  }

  private unready(): void {
    this.rulesRevision++;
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

  private phaseRefusal(): RelayReason {
    return { code: this.started ? 'gameStarted' : 'rankedPhase' };
  }
}
