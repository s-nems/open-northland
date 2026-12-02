import type { Seat } from '@open-northland/data';
import { type PlanRefusal, seatPlan } from '@open-northland/editor/players';
import { conditionNames, type PlanNames } from '@open-northland/editor/rules';
import { type ComputerSeat, type SignalSlots, signalSlots } from '@open-northland/map-format';
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { bcp47Tag, messages } from '../../../../i18n/index.js';
import type { RuleReading } from '../../rules/reading/reading.js';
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
  signals(): SignalSlots;
  planReading(): PlanReading;
  /** The words of a refusal of the plan. */
  refusal(change: PlanRefusal): string;
}

export function shownPlan(ctx: PlayersContext, reading: RuleReading, seat: () => Seat | null): ShownPlan {
  const { words } = ctx;
  const own = words.players.plan;
  const tag = bcp47Tag();
  const hud = messages().hud;
  const plan = (): ComputerSeat => seatPlan(ctx.scope.script, seat() ?? 0);
  const slotsOf = () => signalSlots(ctx.scope.script.signals);
  const names = (): PlanNames => {
    const current = plan();
    const { signals } = ctx.scope.script;
    return {
      condition: conditionNames(current, reading.context, slotsOf()),
      signal: (id) => {
        const signal = signals.find((each) => each.id === id);
        return signal === undefined ? undefined : { label: signal.label, number: signal.slot };
      },
      orders: (orders) => hud[orders],
    };
  };
  return {
    seat,
    plan,
    names,
    signals: slotsOf,
    planReading: () => ({
      context: reading.context,
      names: names(),
      signals: slotsOf(),
      words: own,
      seldomSeconds: SELDOM_SECONDS,
      tag,
    }),
    refusal: (change) =>
      planRefusalText(own.refusals, change, plan(), names(), words.rules.vocabulary.values.list),
  };
}
