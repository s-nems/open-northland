import { aiControlEntity, mapAiRuns } from '../../components/ai/control.js';
import type { World } from '../../ecs/world.js';

/**
 * Ticks between one seat's decision passes - 5 s at the 12 ticks/s base clock (owner ruling: combat,
 * alarms and the scripted handlers run on their own clocks, so the strategy may notice a change this
 * late; what counts is the plan it follows, not how soon it decides). Twenty slots of
 * {@link AI_SEAT_SLOT_STEP_TICKS}, one per player, as the original's 60-tick handler round gives its twenty
 * players a turn each ({@link AI_HANDLER_ROUND_TICKS}). Approximation: a genre-convention seconds-scale
 * strategy cadence, not an original value.
 */
export const COMPUTER_DECISION_INTERVAL_TICKS = 60;

/**
 * How far apart neighbouring decision slots lie, in ticks (authored, a performance trade): every player
 * slot gets a slot of its own around the interval ({@link computerDecisionSlot}).
 */
export const AI_SEAT_SLOT_STEP_TICKS = 3;

/** Seats whose decisions tile the interval first, every second slot apart, so their decisions' module
 *  phases (`COMPUTER_MODULE_PHASE_TICKS` apart, under two slot steps in all) never share a tick; the
 *  higher players fill the slots between. */
const AI_SEATS_PER_TILING = COMPUTER_DECISION_INTERVAL_TICKS / (2 * AI_SEAT_SLOT_STEP_TICKS);

/** The tick within the decision interval on which `player`'s computer decision begins. */
export function computerDecisionSlot(player: number): number {
  const between = Math.floor(player / AI_SEATS_PER_TILING) % 2;
  const slot = (2 * (player % AI_SEATS_PER_TILING) + between) * AI_SEAT_SLOT_STEP_TICKS;
  return slot % COMPUTER_DECISION_INTERVAL_TICKS;
}

/** The slot step of a map-AI-only seat's defence decision (authored): a scripted map's defence keeps its
 *  own timing whatever spread the computer seats use. Coprime with the interval, so every seat gets a slot
 *  of its own. */
export const MAP_AI_SEAT_SLOT_STEP_TICKS = 7;

/** Whether `tick` is one of `player`'s strategic decisions, for a seat a computer controller runs. */
export function computerDecisionDue(tick: number, player: number): boolean {
  return tickInInterval(tick) === computerDecisionSlot(player);
}

function tickInInterval(tick: number): number {
  return tick % COMPUTER_DECISION_INTERVAL_TICKS;
}

/** The index of the decision interval `tick` falls in: a seat's decisions count up by one, since its
 *  slot lies inside the interval. */
export function decisionIndex(tick: number): number {
  return Math.floor(tick / COMPUTER_DECISION_INTERVAL_TICKS);
}

/**
 * Every how many of a seat's decisions its workforce allocator runs (authored, a performance trade): the
 * allocator is the dearest module of a late settlement. Hires, staffing, the flag upkeep, the army floor
 * and the garrison drafts run on this 20 s beat, and the allocator's limits (one collector post per good,
 * the post ramp) count per run. The settlement defence and the military module's orders run on every
 * decision, the 5 s beat. Observed on magiczny_las and diamentowa_dolina at a 4 s decision: against every
 * second decision the seats ended a whole game with no fewer settlers or buildings and with more fighters.
 */
export const WORKFORCE_EVERY_DECISIONS = 4;

/**
 * Every how many of a seat's decisions its build order runs (authored, a performance trade): its line
 * statuses and site searches are the second dearest module of a late settlement. It gives one command a
 * run, so a seat opens or lifts at most one site every 10 s; the sites it keeps open are bounded by its site
 * pace and take minutes to build. It runs on decisions the workforce allocator skips
 * ({@link BUILD_ORDER_BEAT}), so a seat's decision holds at most one of the two.
 */
export const BUILD_ORDER_EVERY_DECISIONS = 2;

/** The build order's beat: one decision after the workforce allocator's. */
export const BUILD_ORDER_BEAT = 1;

/** Whether a module that runs every `every` decisions runs on `player`'s decision at `tick`. The beat is
 *  offset by the seat, so the seats split each slow module's decisions between them. */
export function moduleBeatDue(tick: number, player: number, every: number): boolean {
  return (decisionIndex(tick) + player) % every === 0;
}

/**
 * The scripted handlers' round-robin. Original behavior: each seat's handler gets one
 * turn per 60 ticks, seat `p` on tick `3p` of the round, with the round's index as its turn number.
 */
export const AI_HANDLER_ROUND_TICKS = 60;
const AI_SEAT_TURN_TICKS = 3;

/** The computer seat whose handler turn falls on `tick`, `AI_Disable`d or not, or null on a tick that
 *  is no computer seat's. */
export function machineSeatOnTurn(world: World, tick: number): number | null {
  const offset = tick % AI_HANDLER_ROUND_TICKS;
  if (offset % AI_SEAT_TURN_TICKS !== 0) return null;
  const player = offset / AI_SEAT_TURN_TICKS;
  return aiControlEntity(world, player) === null ? null : player;
}

/** The computer seat whose scripted handler takes its turn on `tick`, or null on a tick that is no
 *  seat's or belongs to a seat the map `AI_Disable`d. */
export function mapAiSeatOnTurn(world: World, tick: number): number | null {
  const player = machineSeatOnTurn(world, tick);
  return player !== null && mapAiRuns(world, player) ? player : null;
}

/** The turn number the handler on `tick` is given: how many whole rounds have passed. */
export function handlerTurn(tick: number): number {
  return Math.floor(tick / AI_HANDLER_ROUND_TICKS);
}

/** Defence shares the existing military decision slot; it runs before the campaign. */
export const MILITARY_DECISION_PHASE = 5;

/** The population module's phase, the lightest module's tick, so a module with no slot of its own shares it:
 *  a seventh phase would land on the next seat's first. */
export const POPULATION_PHASE = 4;

/** The room review's phase, the road module's tick: the lightest of a seat's decision that no other
 *  seat's workforce or build order lands on, and not the tick of the colony survey, which shares the
 *  review's beat. */
export const ROOM_REVIEW_PHASE = 2;

/** The posture review's phase, the room review's tick: off the workforce allocator's, the dearest of a
 *  seat's decision, and three ticks ahead of the military module that acts on the posture. */
export const POSTURE_REVIEW_PHASE = ROOM_REVIEW_PHASE;

/** Whether `tick` is `player`'s defence decision: on the computer slot while a computer controller runs
 *  the seat (`computerControllerRuns`), on the map-AI slot otherwise. */
export function militaryDecisionDue(tick: number, player: number, controllerRuns: boolean): boolean {
  const decision = tick - MILITARY_DECISION_PHASE;
  if (controllerRuns) return computerDecisionDue(decision, player);
  return (
    tickInInterval(decision) === (player * MAP_AI_SEAT_SLOT_STEP_TICKS) % COMPUTER_DECISION_INTERVAL_TICKS
  );
}
