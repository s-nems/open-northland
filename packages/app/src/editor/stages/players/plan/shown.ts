import type { Seat } from '@open-northland/data';
import { type PlanPeople, type PlanRefusal, seatPlan } from '@open-northland/editor/players';
import type { PlanNames } from '@open-northland/editor/rules';
import type { ComputerSeat } from '@open-northland/map-format';
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { bcp47Tag } from '../../../../i18n/index.js';
import { planNames } from '../../../reading/plan-names.js';
import type { RuleReading } from '../../../reading/reading.js';
import type { PlayersContext } from '../context.js';
import { planRefusalText } from './refusals.js';
import type { PlanReading } from './rows.js';

/** The seconds between two checks of a range condition: the game's turns between scans, each a round
 *  of the seats' handlers. */
const SELDOM_SECONDS = (systems.RANGE_SCAN_TURNS * systems.AI_HANDLER_ROUND_TICKS) / TICKS_PER_SECOND;

export interface ShownPlan {
  /** The seat whose plan shows. */
  seat(): Seat | null;
  /** The plan shown, as the script holds it, or blank. */
  plan(): ComputerSeat;
  names(): PlanNames;
  /** What names the people the plan's tasks make. */
  people(): PlanPeople;
  planReading(): PlanReading;
  /** The words of a refusal of the plan. */
  refusal(change: PlanRefusal): string;
}

export function shownPlan(ctx: PlayersContext, reading: RuleReading, seat: () => Seat | null): ShownPlan {
  const { words } = ctx;
  const own = words.players.plan;
  const tag = bcp47Tag();
  const plan = (): ComputerSeat => seatPlan(ctx.scope.script, seat() ?? 0);
  const names = (): PlanNames => planNames(ctx.scope.script, plan(), reading.context);
  const people = (): PlanPeople => ({
    people: reading.names.people,
    seatTribe: reading.names.seatTribe(plan().seat),
  });
  return {
    seat,
    plan,
    names,
    people,
    planReading: () => ({
      context: reading.context,
      names: names(),
      people: people(),
      words: own,
      seldomSeconds: SELDOM_SECONDS,
      tag,
    }),
    refusal: (change) => planRefusalText(own.refusals, change),
  };
}
