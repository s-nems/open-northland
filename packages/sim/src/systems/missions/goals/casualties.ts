import { type PlayerTally, playerTally } from '../../../components/index.js';
import type { DeepReadonly, World } from '../../../ecs/world.js';
import type { MissionGoalOp, NumberSourceOp } from '../script.js';

/** The goals that read a player's casualty tally, and the tally each reads. */
type CasualtyOp = Extract<
  MissionGoalOp,
  { opcode: 'NumberOfHumansDied' | 'SoldiersDied' | 'NumberOfHumansKilled' }
>;
const TALLIES = {
  NumberOfHumansDied: 'humansDied',
  SoldiersDied: 'soldiersDied',
  NumberOfHumansKilled: 'humansKilled',
} as const satisfies Readonly<Record<CasualtyOp['opcode'], keyof DeepReadonly<PlayerTally>>>;

function isCasualtyOp(op: MissionGoalOp): op is CasualtyOp {
  return Object.hasOwn(TALLIES, op.opcode);
}

/** The number sources that read a seat's casualty tally, and the tally each reads. */
type CasualtySource = Extract<NumberSourceOp, { kind: 'peopleLost' | 'soldiersLost' | 'peopleKilled' }>;
const SOURCE_TALLIES = {
  peopleLost: 'humansDied',
  soldiersLost: 'soldiersDied',
  peopleKilled: 'humansKilled',
} as const satisfies Readonly<Record<CasualtySource['kind'], keyof DeepReadonly<PlayerTally>>>;

export function isCasualtySource(source: NumberSourceOp): source is CasualtySource {
  return Object.hasOwn(SOURCE_TALLIES, source.kind);
}

/** What casualty source `source` reads: its seat's tally since the match started. */
export function sourcedCasualties(world: World, source: CasualtySource): number {
  return playerTally(world, source.player)[SOURCE_TALLIES[source.kind]];
}

/** What casualty goal `op` reads of its player's tally now. */
function tallyOf(world: World, op: CasualtyOp): number {
  return playerTally(world, op.player)[TALLIES[op.opcode]];
}

/**
 * Whether casualty goal `op` holds: its tally reaches `amount`, counting only what it gained since
 * `baseline`, the tally when its mission was last switched on, for a goal that counts since then.
 */
export function casualtiesHold(world: World, op: CasualtyOp, baseline: number | undefined): boolean {
  const since = op.sinceActivation === true ? (baseline ?? 0) : 0;
  return tallyOf(world, op) - since >= op.amount;
}

/**
 * The tally each goal of `goals` counts since activation from, as of now: undefined for a mission
 * without such a goal, so only a mission that needs them carries any; 0 for its other goals.
 */
export function tallyBaselines(world: World, goals: readonly MissionGoalOp[]): number[] | undefined {
  if (!goals.some((op) => isCasualtyOp(op) && op.sinceActivation === true)) return undefined;
  return goals.map((op) => (isCasualtyOp(op) && op.sinceActivation === true ? tallyOf(world, op) : 0));
}
