import type { DeepReadonly, World } from '../ecs/world.js';
import { defineWorldSingleton } from '../ecs/world-singleton.js';
import { isValidPlayer, MAX_PLAYERS } from './players/ownership.js';

/** Player-slot bitmasks: slots are `< MAX_PLAYERS`, so each set fits one integer and hashes canonically. */
const matchRules = defineWorldSingleton<{
  /** The seats that play the match; a world declaring none runs no match. */
  participants: number;
  /** Participants that died: their commands are refused from then on. */
  dead: number;
  /** Participants that won; set once, when the standing seats are all mutual friends. */
  won: number;
}>('MatchRules', 'players', () => ({ participants: 0, dead: 0, won: 0 }));

/**
 * The match state the `setMatchParticipants` command opens and the MatchSystem drives. Kept
 * apart from the other rule singletons so declaring a match never materializes them.
 */
export const MatchRules = matchRules.component;

const scriptMatchRules = defineWorldSingleton<{ enabled: boolean }>('ScriptMatchRules', 'players', () => ({
  enabled: false,
}));
export const ScriptMatchRules = scriptMatchRules.component;

const scriptVerdicts = defineWorldSingleton<{
  /** Players a script's `MissionWon` named. */
  won: number;
  /** Players a script's `MissionFailed` named; their commands stay accepted (approximation). */
  lost: number;
}>('ScriptVerdicts', 'players', () => ({ won: 0, lost: 0 }));

/** The outcome a map script declares, apart from the skirmish rule: any valid slot, participant or
 *  not, since a campaign map decides for whoever it names. */
export const ScriptVerdicts = scriptVerdicts.component;

const unplayedSeats = defineWorldSingleton<{ players: number }>('UnplayedSeats', 'players', () => ({
  players: 0,
}));

/** The seats nobody plays from the start: left off the map, or a multiplayer map's seat nobody took.
 *  Set once by the world build. */
export const UnplayedSeats = unplayedSeats.component;

/**
 * One row of a multiplayer map's goal table (`docs/formats/MISSIONS.md`, "Multiplayer goals"). Goods are
 * good type ids. `lastStanding` is no authored row: the app adds it where the map's table and script
 * would leave a match nobody can win.
 */
export type MatchGoal =
  | { readonly kind: 'goods'; readonly goods: readonly { readonly good: number; readonly amount: number }[] }
  | { readonly kind: 'inhabitants'; readonly count: number; readonly soldiers: boolean }
  | { readonly kind: 'wonByMission' }
  | { readonly kind: 'lostByMission' }
  | { readonly kind: 'lastStanding' };

export type MatchVictory = 'script' | 'elimination' | 'goals';

/** The most rows a `setMatchParticipants` payload may carry: a bound on an untrusted payload, above
 *  the nineteen a map authors plus the few the app adds. */
export const MAX_MATCH_GOALS = 32;

/** How many seats play a duel. */
export const DUEL_SEATS = 2;

interface MatchGoalTable {
  /** The seats the table checks: the participants and the seats on the map that cannot die, which
   *  only a row can decide. */
  seats: number;
  goals: MatchGoal[];
  /** Per goal, the players a script's `MissionWon` (a `wonByMission` row) or `MissionFailed` (a
   *  `lostByMission` row) named since the table was set; 0 for every other row. */
  raised: number[];
  /** Participants the table decided, never both: a decided seat is not checked again. */
  won: number;
  lost: number;
  /** The decided seats in the order their verdicts landed, which the ranking sorts. */
  decided: number[];
  /** Seats of `lost` whose world the check after their verdict took off the map. */
  tornDown: number;
  /** The two seats of a duel, which alone the match counts: the first verdict of either decides both.
   *  Absent in every other match. */
  duel?: number | undefined;
}

/** The goal table a multiplayer map plays by and the verdicts it reached. */
const matchGoals = defineWorldSingleton<MatchGoalTable & { enabled: boolean }>(
  'MatchGoals',
  'players',
  () => ({
    enabled: false,
    seats: 0,
    goals: [],
    raised: [],
    won: 0,
    lost: 0,
    decided: [],
    tornDown: 0,
  }),
);

export type MatchOutcome = 'undecided' | 'defeat' | 'victory';

const matchContinuation = defineWorldSingleton<{ players: number }>('MatchContinuation', 'players', () => ({
  players: 0,
}));

/** Local free play after a verdict preserves the result while accepting the seat's own orders. */
export function continueMatch(world: World, player: number): void {
  if (matchOutcome(world, player) === 'undecided' || isContinuingMatch(world, player)) return;
  matchContinuation.write(world, (state) => {
    state.players |= playerBit(player);
  });
}

/** Whether a saved world still grants local orders after a result. */
export function hasMatchContinuation(world: World): boolean {
  return matchContinuation.read(world).players !== 0;
}

export function endMatchContinuation(world: World): void {
  if (!hasMatchContinuation(world)) return;
  matchContinuation.write(world, (state) => {
    state.players = 0;
  });
}

export function isContinuingMatch(world: World, player: number): boolean {
  return isValidPlayer(player) && (matchContinuation.read(world).players & playerBit(player)) !== 0;
}

/** Whether every order of `seat` is refused: it died in the match, and only a trusted local
 *  continuation gives a dead seat its orders back. */
export function seatOrdersRefused(world: World, seat: number): boolean {
  return isPlayerDead(world, seat) && !isContinuingMatch(world, seat);
}

export function playerBit(player: number): number {
  return 1 << player;
}

/** The slots set in `bits`, ascending. */
export function playersOfBits(bits: number): number[] {
  const players: number[] = [];
  for (let p = 0; p < MAX_PLAYERS; p++) if ((bits & playerBit(p)) !== 0) players.push(p);
  return players;
}

export function matchParticipantBits(world: World): number {
  return matchRules.read(world).participants;
}

export function deadPlayerBits(world: World): number {
  return matchRules.read(world).dead;
}

/** The two seats of a duel, 0 in any other match. */
function duelBits(world: World): number {
  const table = matchGoals.read(world);
  return table.enabled ? (table.duel ?? 0) : 0;
}

/** The seats whose verdicts end the match: a duel's two, else every participant. */
export function countedSeatBits(world: World): number {
  return duelBits(world) || matchParticipantBits(world);
}

/** The skirmish rule's winners; a non-zero set is a decided match, and a script's verdicts are not
 *  part of it because the death check keeps running after a scripted win (reading). */
export function wonPlayerBits(world: World): number {
  return matchRules.read(world).won;
}

export function wonByScriptBits(world: World): number {
  return scriptVerdicts.read(world).won;
}

export function lostByScriptBits(world: World): number {
  return scriptVerdicts.read(world).lost;
}

export function isMatchParticipant(world: World, player: number): boolean {
  return isValidPlayer(player) && (matchParticipantBits(world) & playerBit(player)) !== 0;
}

/** Whether `player` died in the match. A non-participant or an invalid slot never dies. */
export function isPlayerDead(world: World, player: number): boolean {
  return isValidPlayer(player) && (deadPlayerBits(world) & playerBit(player)) !== 0;
}

export function matchEnded(world: World): boolean {
  const rules = matchRules.read(world);
  if (goalsMatchVictory(world)) {
    const goals = matchGoals.read(world);
    const counted = countedSeatBits(world);
    return counted !== 0 && ((goals.won | goals.lost) & counted) === counted;
  }
  return (
    rules.participants !== 0 &&
    ((rules.dead | rules.won | wonByScriptBits(world) | lostByScriptBits(world)) & rules.participants) ===
      rules.participants
  );
}

/** A defeat outranks a victory: a seat that died, or that a script failed, has lost whatever else is
 *  marked. A goal table's verdict is the one it reached first, a death included. */
export function matchOutcome(world: World, player: number): MatchOutcome {
  if (!isValidPlayer(player)) return 'undecided';
  const bit = playerBit(player);
  if (goalsMatchVictory(world)) {
    const goals = matchGoals.read(world);
    if ((goals.lost & bit) !== 0) return 'defeat';
    return (goals.won & bit) !== 0 ? 'victory' : 'undecided';
  }
  if (isPlayerDead(world, player) || (lostByScriptBits(world) & bit) !== 0) return 'defeat';
  if (((wonPlayerBits(world) | wonByScriptBits(world)) & bit) !== 0) return 'victory';
  return 'undecided';
}

/** The seat that won a duel; null before its end, in any other match, and where neither seat won it: an
 *  ended duel without a winner lost both its seats on one check. */
export function duelWinner(world: World): number | null {
  return playersOfBits(matchGoals.read(world).won & duelBits(world))[0] ?? null;
}

/** What decided a duel: a rule of the map, or the defeat of a player, whose people died out or who
 *  surrendered. */
export type DuelCause = 'map' | 'defeat';

/** What decided a duel, read on the tick that ended it: a loser's people may die out later as well. Null
 *  before its end and in any other match. */
export function duelCause(world: World): DuelCause | null {
  const duel = duelBits(world);
  if (duel === 0 || !matchEnded(world)) return null;
  return (deadPlayerBits(world) & duel) === 0 ? 'map' : 'defeat';
}

/** The valid slots of `players` as a bitmask. An imported log carries untyped payloads. */
function bitsOfPlayers(players: readonly number[]): number {
  let bits = 0;
  if (Array.isArray(players)) for (const p of players) if (isValidPlayer(p)) bits |= playerBit(p);
  return bits;
}

/** Replace the participant set with the valid slots of `players`; a seat dropped from the set also loses
 *  its dead or won mark. Goals mode plays by `goals`, copied, with no verdict reached yet, over the
 *  participants and `goalSeats`, and counts the `duel` seats alone where there are any: they take part,
 *  and so may die, whatever `players` says. */
export function setMatchParticipants(
  world: World,
  players: readonly number[],
  victory: MatchVictory = 'elimination',
  goals: readonly MatchGoal[] = [],
  goalSeats: readonly number[] = [],
  duel: readonly number[] = [],
): void {
  if (!Array.isArray(players)) return; // an imported log carries untyped payloads
  const duelists = victory === 'goals' ? bitsOfPlayers(duel) : 0;
  const bits = bitsOfPlayers(players) | duelists;
  matchRules.write(world, (rules) => {
    rules.participants = bits;
    rules.dead &= bits;
    rules.won &= bits;
    if (victory !== 'elimination') rules.won = 0;
  });
  endMatchContinuation(world);
  const enabled = victory === 'script';
  if (scriptedMatchVictory(world) !== enabled) {
    scriptMatchRules.write(world, (rules) => {
      rules.enabled = enabled;
    });
  }
  if (victory === 'goals') {
    const rows = Array.isArray(goals) ? goals : [];
    matchGoals.write(world, (table) => {
      table.enabled = true;
      table.seats = bits | bitsOfPlayers(goalSeats);
      table.goals = rows.map(copyGoal);
      table.raised = rows.map(() => 0);
      table.won = 0;
      table.lost = 0;
      table.decided = [];
      table.tornDown = 0;
      table.duel = duelists === 0 ? undefined : duelists;
    });
  } else if (goalsMatchVictory(world)) {
    matchGoals.write(world, (table) => {
      table.enabled = false;
    });
  }
}

function copyGoal(goal: MatchGoal): MatchGoal {
  switch (goal.kind) {
    case 'goods':
      return { kind: 'goods', goods: goal.goods.map(({ good, amount }) => ({ good, amount })) };
    case 'inhabitants':
      return { kind: 'inhabitants', count: goal.count, soldiers: goal.soldiers };
    case 'wonByMission':
    case 'lostByMission':
    case 'lastStanding':
      return { kind: goal.kind };
  }
}

/** Record the seats nobody plays, replacing any earlier set; an invalid slot is dropped. */
export function setUnplayedSeats(world: World, players: readonly number[]): void {
  if (!Array.isArray(players)) return; // an imported log carries untyped payloads
  const bits = bitsOfPlayers(players);
  if (unplayedSeats.read(world).players === bits) return;
  unplayedSeats.write(world, (seats) => {
    seats.players = bits;
  });
}

/** Whether nobody plays `player`'s seat: nobody did from the start, or the goal table's loser teardown
 *  took it off the map. */
export function isSeatUnplayed(world: World, player: number): boolean {
  if (!isValidPlayer(player)) return false;
  return ((unplayedSeats.read(world).players | matchGoals.read(world).tornDown) & playerBit(player)) !== 0;
}

export function markPlayerDead(world: World, player: number): void {
  if (!isMatchParticipant(world, player)) return;
  matchRules.write(world, (rules) => {
    rules.dead |= playerBit(player);
  });
}

export function markPlayersWon(world: World, bits: number): void {
  matchRules.write(world, (rules) => {
    rules.won = bits & rules.participants;
  });
}

/** Record a script's verdict for `player`. A mark already held takes no write. */
export function markScriptVerdict(world: World, player: number, verdict: 'won' | 'lost'): void {
  if (!isValidPlayer(player)) return;
  const bit = playerBit(player);
  if ((scriptVerdicts.read(world)[verdict] & bit) !== 0) return;
  scriptVerdicts.write(world, (verdicts) => {
    verdicts[verdict] |= bit;
  });
}

export function scriptedMatchVictory(world: World): boolean {
  return scriptMatchRules.read(world).enabled;
}

export function goalsMatchVictory(world: World): boolean {
  return matchGoals.read(world).enabled;
}

export function matchGoalTable(world: World): DeepReadonly<MatchGoalTable> {
  return matchGoals.read(world);
}

/** Record that a script's `MissionWon` (`won`) or `MissionFailed` named `player`, on every goal row
 *  that waits for it; the next goal check reads it. A mark already held takes no write. */
export function raiseMissionGoal(world: World, player: number, verdict: 'won' | 'lost'): void {
  if (!isValidPlayer(player)) return;
  const kind = verdict === 'won' ? 'wonByMission' : 'lostByMission';
  const bit = playerBit(player);
  const table = matchGoals.read(world);
  if (!table.goals.some((goal, i) => goal.kind === kind && ((table.raised[i] ?? 0) & bit) === 0)) return;
  matchGoals.write(world, (rows) => {
    rows.goals.forEach((goal, i) => {
      if (goal.kind === kind) rows.raised[i] = (rows.raised[i] ?? 0) | bit;
    });
  });
}

/** Record the goal table's verdict for a seat it has not yet decided. */
export function markGoalVerdict(world: World, player: number, verdict: 'won' | 'lost'): void {
  const bit = playerBit(player);
  const table = matchGoals.read(world);
  if (((table.won | table.lost) & bit) !== 0) return;
  matchGoals.write(world, (rows) => {
    rows[verdict] |= bit;
    rows.decided.push(player);
  });
}

/** Record that the loser teardown ran for `player`, so the next check skips it. */
export function markGoalTeardown(world: World, player: number): void {
  matchGoals.write(world, (rows) => {
    rows.tornDown |= playerBit(player);
  });
}

export interface MatchRank {
  readonly player: number;
  readonly outcome: 'victory' | 'defeat';
}

/**
 * The goal table's ranking: the winners in the order they won, then the losers from the last to lose to
 * the first. Original behavior (read from the owned copy): wins and losses are numbered on separate
 * counters, and the ranking sorts winners by theirs and losers by theirs reversed. Empty under any
 * other rule. A duel ranks its two seats alone.
 */
export function matchRanking(world: World): readonly MatchRank[] {
  const table = matchGoals.read(world);
  if (!table.enabled) return [];
  const won = (player: number): boolean => (table.won & playerBit(player)) !== 0;
  const duel = duelBits(world);
  const decided =
    duel === 0 ? table.decided : table.decided.filter((player) => (duel & playerBit(player)) !== 0);
  return [
    ...decided.filter(won).map((player) => ({ player, outcome: 'victory' as const })),
    ...decided
      .filter((player) => !won(player))
      .reverse()
      .map((player) => ({ player, outcome: 'defeat' as const })),
  ];
}

export interface MatchRulesView {
  /** The seats the match counts: in a duel its two alone. */
  readonly participants: readonly number[];
  readonly victory: MatchVictory;
  /** Whether the seats left standing win once every rival is out: the skirmish rule, a goal table's
   *  `lastStanding` row, or a duel. */
  readonly lastStanding: boolean;
}

export function matchRulesView(world: World): MatchRulesView {
  const goals = goalsMatchVictory(world);
  const victory: MatchVictory = goals ? 'goals' : scriptedMatchVictory(world) ? 'script' : 'elimination';
  return {
    participants: playersOfBits(countedSeatBits(world)),
    victory,
    lastStanding:
      victory === 'elimination' ||
      duelBits(world) !== 0 ||
      (goals && matchGoals.read(world).goals.some((goal) => goal.kind === 'lastStanding')),
  };
}
