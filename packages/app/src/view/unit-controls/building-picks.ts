import { type ContentSet, lastByTypeId, withPlayedPosts } from '@open-northland/data';
import type { TargetFlashTone, TargetMark } from '@open-northland/render';
import {
  type Entity,
  MAX_UNIT_ORDER_MEMBERS,
  type PlayerCommand,
  type UnitSelectionCommand,
  type WorldSnapshot,
} from '@open-northland/sim';
import { pickTopAt } from '@open-northland/world-view/picking';
import {
  coinDrillHighlight,
  computeAssignHighlight,
  computeHouseHighlight,
  drillPick,
  houseAssignableAt,
  markOf,
  schoolPick,
  sitePick,
  type TradeHouseRule,
  tradeHousePick,
  workerGroupAt,
} from './highlights/index.js';
import type { AnsweredOrders } from './orders/answered.js';
import { coinDrillersAt, isFighterSettler } from './orders/coin-drill.js';
import type { UnitOrderController } from './orders/controller.js';
import { enqueueUnitSelection } from './orders/group.js';
import type { UnitTargets } from './unit-targets.js';

/** The orders that resolve by clicking one of the player's own buildings. */
export type BuildingPickKind = 'workplace' | 'home' | 'building-site' | 'learning-place' | 'trade-house';

export interface BuildingPicksDeps {
  readonly onOrderLimit?: (() => void) | undefined;
  readonly snapshot: () => WorldSnapshot;
  readonly targets: Pick<UnitTargets, 'buildings' | 'owned'>;
  readonly content: ContentSet;
  readonly enqueue: (command: PlayerCommand) => void;
  readonly orders: () => Pick<UnitOrderController, 'openSchool'>;
  /** The sim's trade-stop rule as its last answer, which the trade-house pick lights by; absent, the
   *  pick lights nothing. */
  readonly canAttachTradeHouse?: TradeHouseRule | undefined;
  /** Says why the sim kept a house off a route; absent, the refusal is silent. */
  readonly onTradeRefused?: ((house: number) => void) | undefined;
  /** The same rule asked as the pick's click lands, which it orders by; absent, it orders nothing. */
  readonly askAttachTradeHouse?: ((trader: number, house: number) => Promise<boolean>) | undefined;
  /** Where the orders a host answer decides wait for it. */
  readonly answered: AnsweredOrders;
  /** Flashes an order's target once; absent, nothing is drawn. */
  readonly flashTarget?: ((entity: number, tone: TargetFlashTone) => void) | undefined;
}

/** What each pick of a building takes: the buildings it may name, the ones it lights and the orders a
 *  press on one issues. */
export interface BuildingPicks {
  /** The frontmost building at a world point that a press of `kind` names, or null. */
  at(world: { readonly x: number; readonly y: number }, kind: BuildingPickKind): number | null;
  highlight(snapshot: WorldSnapshot, kind: BuildingPickKind, settlers: readonly number[]): TargetMark[];
  /** The settlers among `settlers` that may take a course at the school `building`. */
  learnersAt(building: number, settlers: readonly number[]): readonly number[];
  /** The soldiers among `settlers` a press on the barracks `building` coin-drills, while its coins last,
   *  and the civilians it enlists. The coin drill is never queued, and a soldier never enlists again. */
  drillsAt(
    building: number,
    settlers: readonly number[],
    queued: boolean,
  ): { readonly drillers: readonly number[]; readonly recruits: readonly number[] };
  /** Order `settlers` at `building`, true when it ordered anyone; a `queued` press lines a site or a
   *  drill up behind each settler's current order. */
  order(building: number, kind: BuildingPickKind, settlers: readonly number[], queued: boolean): boolean;
}

/** One mark per target over several judgings of it: lit where any of them lit it. */
function litByAny(judgings: readonly (readonly TargetMark[])[]): TargetMark[] {
  const lit = new Map<number, boolean>();
  for (const marks of judgings)
    for (const mark of marks) lit.set(mark.id, lit.get(mark.id) === true || mark.tone === 'candidate');
  return [...lit].map(([id, candidate]) => markOf(id, candidate));
}

export function createBuildingPicks(deps: BuildingPicksDeps): BuildingPicks {
  const { content } = deps;
  const byType = lastByTypeId(content.buildings.map((b) => withPlayedPosts(content, b)));
  const canTrade: TradeHouseRule = deps.canAttachTradeHouse ?? (() => false);

  const learnersAt = (building: number, settlers: readonly number[]): readonly number[] =>
    settlers.filter((settler) => schoolPick.assignableAt(deps.snapshot(), building, settler, byType));

  const drillsAt: BuildingPicks['drillsAt'] = (building, settlers, queued) => {
    const snapshot = deps.snapshot();
    return {
      drillers: queued ? [] : coinDrillersAt(content, snapshot, building, settlers, byType),
      recruits: settlers.filter(
        (settler) =>
          !isFighterSettler(content, snapshot, settler) &&
          drillPick.assignableAt(snapshot, building, settler, byType),
      ),
    };
  };

  const candidates = (kind: BuildingPickKind) => {
    switch (kind) {
      case 'trade-house':
        // The one pick that reaches beyond the player's own houses: a trader's exchange happens at
        // another tribe's house that offers an agreement.
        return deps.targets.buildings();
      case 'building-site':
        return [
          ...deps.targets.owned('building'),
          ...deps.targets.owned('palisade'),
          ...deps.targets.owned('roadsite'),
        ];
      default:
        return deps.targets.owned('building');
    }
  };

  /** Put `house` on the route of each trader the sim admits, once it answered. */
  const attachTradeHouse = (house: number, traders: readonly number[]): boolean => {
    const ask = deps.askAttachTradeHouse;
    if (ask === undefined || traders.length === 0) return false;
    deps.answered.after(Promise.all(traders.map((trader) => ask(trader, house))), (verdicts) => {
      const commands: UnitSelectionCommand[] = traders.flatMap((trader, index) =>
        verdicts[index] === true
          ? [{ kind: 'attachTradeHouse', entity: trader as Entity, house: house as Entity }]
          : [],
      );
      enqueueUnitSelection(commands, deps.enqueue, deps.onOrderLimit);
      if (commands.length < traders.length) deps.onTradeRefused?.(house);
    });
    return true;
  };

  /** The capacity-bound placements go out as one group order, so the sim seats unplaced members first at
   *  the tick it applies them: a quick second click then places the rest, even before the snapshot shows
   *  the first click's result. */
  const placeGroup = (command: PlayerCommand): boolean => {
    deps.enqueue(command);
    return true;
  };

  const enqueueSelection = (commands: readonly UnitSelectionCommand[]): boolean =>
    enqueueUnitSelection([...commands], deps.enqueue, deps.onOrderLimit);

  const place = (
    target: number,
    kind: Exclude<BuildingPickKind, 'trade-house'>,
    settlers: readonly number[],
    queued: boolean,
  ): boolean => {
    const snapshot = deps.snapshot();
    const building = target as Entity;
    const queue = queued ? { queued } : {};
    switch (kind) {
      case 'workplace': {
        // This pick places each settler's current trade only; it never re-trades.
        const members = workerGroupAt(content, snapshot, target, settlers, byType);
        return (
          members !== null &&
          members.length > 0 &&
          placeGroup({ kind: 'assignWorkerGroup', building, members })
        );
      }
      case 'home': {
        if (!houseAssignableAt(snapshot, target, settlers, byType, content.goods)) return false;
        const members = settlers.map((settler) => ({ entity: settler as Entity }));
        return placeGroup({ kind: 'assignHouseGroup', members, house: building });
      }
      case 'building-site':
        return enqueueSelection(
          settlers
            .filter((settler) => sitePick.assignableAt(snapshot, target, settler, byType))
            .map((settler) => ({
              kind: 'assignBuilder',
              entity: settler as Entity,
              site: building,
              ...queue,
            })),
        );
      case 'learning-place': {
        const { drillers, recruits } = drillsAt(target, settlers, queued);
        return enqueueSelection([
          ...recruits.map(
            (settler): UnitSelectionCommand => ({
              kind: 'trainSoldier',
              entity: settler as Entity,
              house: building,
              ...queue,
            }),
          ),
          ...drillers.map(
            (settler): UnitSelectionCommand => ({
              kind: 'orderCoinDrill',
              entity: settler as Entity,
              house: building,
            }),
          ),
        ]);
      }
    }
  };

  return {
    at: (world, kind) => pickTopAt(candidates(kind), world.x, world.y),
    highlight(snapshot, kind, settlers) {
      switch (kind) {
        case 'workplace':
          return computeAssignHighlight(content, snapshot, settlers, byType);
        case 'home':
          return computeHouseHighlight(snapshot, settlers, byType, content.goods);
        case 'building-site':
          return sitePick.highlight(snapshot, settlers, byType);
        case 'trade-house':
          return tradeHousePick.highlight(snapshot, settlers, canTrade);
        case 'learning-place': {
          const fighters = settlers.filter((settler) => isFighterSettler(content, snapshot, settler));
          const fighting = new Set(fighters);
          const recruits = settlers.filter((settler) => !fighting.has(settler));
          return [
            ...litByAny([
              drillPick.highlight(snapshot, recruits, byType),
              coinDrillHighlight(content, snapshot, fighters, byType),
            ]),
            ...schoolPick.highlight(snapshot, settlers, byType),
          ];
        }
      }
    },
    learnersAt,
    drillsAt,
    order(building, kind, settlers, queued) {
      if (settlers.length > MAX_UNIT_ORDER_MEMBERS) {
        deps.onOrderLimit?.();
        return false;
      }
      if (kind === 'trade-house') return attachTradeHouse(building, settlers);
      if (kind === 'learning-place') {
        // A school's course is chosen in its dialog.
        const learners = learnersAt(building, settlers);
        if (learners.length > 0) return deps.orders().openSchool(building, learners);
      }
      const ordered = place(building, kind, settlers, queued);
      if (ordered) deps.flashTarget?.(building, 'assign');
      return ordered;
    },
  };
}
