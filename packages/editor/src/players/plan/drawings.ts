import {
  type AiTask,
  BUILD_DEFAULT_COUNT,
  type ComputerSeat,
  type ConditionRef,
  type NodePlace,
  type Place,
} from '@open-northland/map-format';
import { placeSize } from '../../rules/script/places.js';

/** When a task runs: always (a standing order), while a condition holds, or never (`inactive`, or under
 *  `'never'`). A conditional task whose condition is unfilled names none. */
export type TaskHold =
  | { readonly kind: 'standing' }
  | { readonly kind: 'conditional'; readonly condition: ConditionRef | null }
  | { readonly kind: 'inactive' };

/** A place a drawing stands on: its id, its node and its reach in hexes, 0 for a point. */
export interface PlanSpot {
  readonly place: string;
  readonly hx: number;
  readonly hy: number;
  readonly range: number;
}

/** The soldiers a task keeps or sends: at least `min` or none, at most `max`, absent no cap. */
export type SoldierBounds = Readonly<Extract<AiTask, { kind: 'defend' }>['soldiers']>;

/** What one part of a computer plan does on the map, in the plan's order; `task` is the task's index. */
export type PlanDrawing =
  | { readonly kind: 'idleArea'; readonly area: PlanSpot }
  | {
      readonly kind: 'defend';
      readonly task: number;
      readonly hold: TaskHold;
      readonly area: PlanSpot;
      readonly soldiers: SoldierBounds;
    }
  | {
      readonly kind: 'attack';
      readonly task: number;
      readonly hold: TaskHold;
      /** Where the band gathers; null while unfilled or deleted. */
      readonly rally: PlanSpot | null;
      readonly target: PlanSpot;
      readonly soldiers: SoldierBounds;
    }
  | {
      readonly kind: 'spawnPeople';
      readonly task: number;
      readonly hold: TaskHold;
      readonly point: PlanSpot;
      readonly count: number;
    }
  | {
      /** A band that strikes a seat gathers at its rally point; what it strikes the plan cannot draw. */
      readonly kind: 'attackSeat';
      readonly task: number;
      readonly hold: TaskHold;
      readonly rally: PlanSpot;
      readonly soldiers: SoldierBounds;
    }
  | {
      /** A landing: where its band gathers and goes ashore, each null while unfilled or deleted, and the
       *  area it attacks. */
      readonly kind: 'landing';
      readonly task: number;
      readonly hold: TaskHold;
      readonly rally: PlanSpot | null;
      readonly landAt: PlanSpot | null;
      readonly target: PlanSpot;
      readonly soldiers: SoldierBounds;
    }
  | {
      /** A build's area, with how many buildings it keeps there. */
      readonly kind: 'build';
      readonly task: number;
      readonly hold: TaskHold;
      readonly area: PlanSpot;
      readonly count: number;
    }
  | {
      /** A patrol's round: the nodes of its route in walking order. */
      readonly kind: 'patrol';
      readonly task: number;
      readonly hold: TaskHold;
      readonly points: readonly PlanSpot[];
      readonly soldiers: SoldierBounds;
    };

/** When `task` runs. */
export function holdOf(task: AiTask): TaskHold {
  const { condition } = task;
  if ((task.kind !== 'disband' && task.inactive === true) || condition === 'never')
    return { kind: 'inactive' };
  return condition === 'always' ? { kind: 'standing' } : { kind: 'conditional', condition };
}

function spotOf(place: NodePlace): PlanSpot {
  return { place: place.id, hx: place.hx, hy: place.hy, range: placeSize(place) };
}

/**
 * What `plan` does on the map with the script's `places`: its idle soldiers' post, then each task that
 * stands on a place. A task whose place is unfilled or deleted, an attack without its target, and the
 * tasks that stand on no place (`setStance`, `disband`, `setParts`, `switchOnRule`) draw nothing; a
 * band that strikes a seat draws its rally point alone, a patrol the nodes of its route.
 */
export function planDrawings(plan: ComputerSeat, places: readonly Place[]): readonly PlanDrawing[] {
  const byId = new Map(places.map((place) => [place.id, place]));
  const spot = (id: Place['id'] | null | undefined): PlanSpot | null => {
    const place = id === null || id === undefined ? undefined : byId.get(id);
    return place === undefined || place.kind === 'route' ? null : spotOf(place);
  };
  const drawings: PlanDrawing[] = [];
  const post = spot(plan.idleArea);
  if (post !== null) drawings.push({ kind: 'idleArea', area: post });
  for (const [task, row] of plan.tasks.entries()) {
    switch (row.kind) {
      case 'defend': {
        const area = spot(row.area);
        if (area !== null)
          drawings.push({ kind: 'defend', task, hold: holdOf(row), area, soldiers: row.soldiers });
        break;
      }
      case 'attack': {
        const target = spot(row.area);
        if (target !== null)
          drawings.push({
            kind: 'attack',
            task,
            hold: holdOf(row),
            rally: spot(row.rally),
            target,
            soldiers: row.soldiers,
          });
        break;
      }
      case 'spawnPeople': {
        const point = spot(row.point);
        if (point !== null)
          drawings.push({ kind: 'spawnPeople', task, hold: holdOf(row), point, count: row.count });
        break;
      }
      case 'attackSeat': {
        const rally = spot(row.rally);
        if (rally !== null)
          drawings.push({ kind: 'attackSeat', task, hold: holdOf(row), rally, soldiers: row.soldiers });
        break;
      }
      case 'landing': {
        const target = spot(row.area);
        if (target !== null)
          drawings.push({
            kind: 'landing',
            task,
            hold: holdOf(row),
            rally: spot(row.rally),
            landAt: spot(row.landAt),
            target,
            soldiers: row.soldiers,
          });
        break;
      }
      case 'build': {
        const area = spot(row.area);
        if (area !== null)
          drawings.push({
            kind: 'build',
            task,
            hold: holdOf(row),
            area,
            count: row.count ?? BUILD_DEFAULT_COUNT,
          });
        break;
      }
      case 'patrol': {
        const route = row.route === null ? undefined : byId.get(row.route);
        const points =
          route?.kind === 'route'
            ? route.nodes.map(({ hx, hy }): PlanSpot => ({ place: route.id, hx, hy, range: 0 }))
            : [];
        if (points.length > 0)
          drawings.push({ kind: 'patrol', task, hold: holdOf(row), points, soldiers: row.soldiers });
        break;
      }
      case 'setStance':
      case 'disband':
      case 'setParts':
      case 'switchOnRule':
        break;
    }
  }
  return drawings;
}
