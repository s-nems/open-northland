import {
  aiControlEntity,
  ComputerOperations,
  type LandingLeg,
  type OperationEndReason,
  type OperationKind,
  type OperationState,
} from '../../../../../src/components/index.js';
import type { Entity, World } from '../../../../../src/ecs/world.js';

/** One of a seat's operations as plain data, which later decisions leave as it was. */
export interface OperationView {
  readonly id: number;
  readonly kind: OperationKind;
  readonly state: OperationState;
  readonly since: number;
  readonly members: readonly Entity[];
  readonly target: {
    readonly hx: number;
    readonly hy: number;
    readonly entity: Entity | null;
    readonly owner: number | null;
  };
  readonly reason: OperationEndReason | null;
  /** A hold's radius around its target, its post, and the men it sent with every reinforcement. */
  readonly hold: {
    readonly range: number;
    readonly post: { readonly hx: number; readonly hy: number };
    readonly sentMen: number;
  } | null;
  /** A raid's flank waypoints and leg, head count at the start, people struck and killed. */
  readonly raid: {
    readonly waypoints: readonly { readonly hx: number; readonly hy: number }[];
    readonly leg: number;
    readonly startMen: number;
    readonly struck: number;
    readonly killed: number;
  } | null;
  /** A landing's or rescue's ships and where each is on its voyage, head count at the start, men set
   *  ashore. */
  readonly landing: {
    readonly ships: readonly {
      readonly vehicle: Entity;
      readonly leg: LandingLeg;
      readonly shore: { readonly hx: number; readonly hy: number };
    }[];
    readonly startShips: number;
    readonly startMen: number;
    readonly landed: number;
  } | null;
}

/** `seat`'s operations, ascending id; the ones ended this decision included. */
export function seatOperationsOf(world: World, seat: number): readonly OperationView[] {
  const carrier = aiControlEntity(world, seat);
  const held = carrier === null ? undefined : world.tryGet(carrier, ComputerOperations);
  return (held?.operations ?? []).map((op) => ({
    id: op.id,
    kind: op.kind,
    state: op.state,
    since: op.since,
    members: [...op.members],
    target: { ...op.target },
    reason: op.reason,
    hold:
      op.kind === 'hold'
        ? { range: op.range, post: { hx: op.post.hx, hy: op.post.hy }, sentMen: op.sentMen }
        : null,
    raid:
      op.kind === 'raid'
        ? {
            waypoints: op.waypoints.map((w) => ({ hx: w.hx, hy: w.hy })),
            leg: op.leg,
            startMen: op.startMen,
            struck: op.struck.length,
            killed: op.killed,
          }
        : null,
    landing:
      op.kind === 'landing' || op.kind === 'rescue'
        ? {
            ships: op.ships.map((ship) => ({
              vehicle: ship.vehicle,
              leg: ship.leg,
              shore: { hx: ship.shore.hx, hy: ship.shore.hy },
            })),
            startShips: op.startShips,
            startMen: op.startMen,
            landed: op.landed,
          }
        : null,
  }));
}
