import { PathFollow, Position } from '../components/index.js';
import { type Fixed, ONE } from '../core/fixed.js';
import type { ChangeFeed, Entity, World } from '../ecs/world.js';
import { stepWalkLeg, type WalkLegRule } from '../systems/movement/stepping.js';

/**
 * A walker's `Position` read view while it walks a leg: where it stood at tick `at`, and the rule its
 * steps follow from there, which {@link positionAt} replays. The movement pass announces a leg once and
 * writes the steps the view derives unseen, so a snapshot delta carries a walker once per leg instead of
 * once per tick. Anyone else's read view is the stored `{ x, y }`.
 */
export interface WalkLegView extends WalkLegRule {
  readonly x: Fixed;
  readonly y: Fixed;
  readonly at: number;
}

interface LegEntry {
  readonly view: WalkLegView;
  /** The Position revision the view accounts for: any other write to the Position voids it. */
  revision: number;
  /** The tick of the last step the view announced or derived. */
  confirmedAt: number;
  /** Whether the view had not reached its stop by then, so it still derives movement. */
  moving: boolean;
}

/**
 * The legs the walkers' read views derive their positions from, kept beside a world whose snapshots are
 * taken. Read-path only: it decides which Position writes the touched log hears and nothing a system reads.
 * Invariant, which the registered verifier checks: a view whose revision is current derives the stored
 * Position at the current tick. The movement pass keeps it through {@link beginPass}, {@link seesStep},
 * {@link stepped} and {@link settle}; a view that stops deriving the walker is sent afresh.
 */
export class WalkLegs {
  private readonly entries: (LegEntry | undefined)[] = [];
  /** Walkers whose path or Position came or went, which the next pass looks at. */
  private readonly membership: ChangeFeed;
  private tick = 0;

  constructor(private readonly world: World) {
    this.membership = world.watchChanges([PathFollow, Position], []);
    world.registerCacheVerifier('walkLegs', () => this.verify());
  }

  /** Begin the movement pass of `tick`. A walker whose path was dropped is sent afresh where the last step
   *  left it, so one that stands carries its own `{ x, y }` again. */
  beginPass(tick: number): void {
    this.tick = tick;
    if (!this.membership.pending) return;
    if (this.membership.drain(this.recheck)) {
      for (let e = 0; e < this.entries.length; e++)
        if (this.entries[e] !== undefined) this.recheck(e as Entity);
    }
  }

  private readonly recheck = (e: Entity): void => {
    const entry = this.entries[e];
    if (entry === undefined) return;
    const world = this.world;
    if (!world.isAlive(e) || !world.has(e, Position)) {
      this.entries[e] = undefined;
      return;
    }
    // A walker the pass meets settles there.
    if (world.has(e, PathFollow)) return;
    if (entry.revision === world.revisionOf(e, Position)) world.resendReadView(e, Position);
    this.entries[e] = undefined;
  };

  /** Whether the step of `e` by `rule` this tick must reach the touched log: false while `e`'s view
   *  derives that very step. `regular` is false for a step the rule does not describe alone (a creature
   *  spending what is left of its pace on its next leg). */
  seesStep(e: Entity, rule: Readonly<WalkLegRule>, regular: boolean): boolean {
    if (!regular) return true;
    const entry = this.entries[e];
    if (entry === undefined || !entry.moving || entry.confirmedAt !== this.tick - 1) return true;
    return entry.revision !== this.world.revisionOf(e, Position) || !sameRule(entry.view, rule);
  }

  /** Record the step that just moved `e` to `p` by `rule`: a seen step announces the rule from `p`. */
  stepped(
    e: Entity,
    rule: Readonly<WalkLegRule>,
    seen: boolean,
    p: { readonly x: Fixed; readonly y: Fixed },
  ): void {
    if (rule.endsAt === undefined && rule.pace === undefined) {
      this.entries[e] = undefined;
      return;
    }
    const revision = this.world.revisionOf(e, Position) ?? -1;
    const moving = p.x !== rule.toX || p.y !== rule.toY;
    const entry = this.entries[e];
    if (seen || entry === undefined) {
      this.grow(e);
      this.entries[e] = { view: legView(p, this.tick, rule), revision, confirmedAt: this.tick, moving };
      return;
    }
    entry.revision = revision;
    entry.confirmedAt = this.tick;
    entry.moving = moving;
  }

  /** End `e`'s turn in the pass: a view `e` took no step by this tick (held, turning, its walk dropped, or
   *  standing at the leg's stop) is sent afresh, so a reader of the carried `{ x, y }` meets where it stands. */
  settle(e: Entity): void {
    const entry = this.entries[e];
    if (entry === undefined || entry.confirmedAt === this.tick) return;
    if (entry.revision === this.world.revisionOf(e, Position)) this.world.resendReadView(e, Position);
    this.entries[e] = undefined;
  }

  /** `e`'s Position read view for its stored `value` at `revision`: its leg while that accounts for it. */
  readView(e: Entity, value: unknown, revision: number): unknown {
    const entry = this.entries[e];
    return entry !== undefined && entry.revision === revision ? entry.view : value;
  }

  private grow(e: Entity): void {
    while (this.entries.length < e) this.entries.push(undefined);
  }

  private verify(): string[] {
    const out: string[] = [];
    const world = this.world;
    for (let e = 0; e < this.entries.length; e++) {
      const entry = this.entries[e];
      if (entry === undefined || !world.isAlive(e as Entity)) continue;
      const live = world.tryGet(e as Entity, Position);
      if (live === undefined || entry.revision !== world.revisionOf(e as Entity, Position)) continue;
      const derived = positionAt(entry.view, this.tick);
      if (derived?.x !== live.x || derived.y !== live.y) {
        out.push(
          `walk leg of entity ${e} derives (${derived?.x}, ${derived?.y}) at tick ${this.tick}, ` +
            `its Position is (${live.x}, ${live.y})`,
        );
      }
    }
    return out;
  }
}

function legView(
  p: { readonly x: Fixed; readonly y: Fixed },
  at: number,
  rule: Readonly<WalkLegRule>,
): WalkLegView {
  return {
    x: p.x,
    y: p.y,
    at,
    toX: rule.toX,
    toY: rule.toY,
    endsAt: rule.endsAt,
    pace: rule.pace,
    cap: rule.cap,
  };
}

function sameRule(a: Readonly<WalkLegRule>, b: Readonly<WalkLegRule>): boolean {
  return a.toX === b.toX && a.toY === b.toY && a.endsAt === b.endsAt && a.pace === b.pace && a.cap === b.cap;
}

const byWorld = new WeakMap<World, WalkLegs>();

/** The legs kept for `world`, made with its first snapshot clone cache. */
export function walkLegsFor(world: World): WalkLegs {
  let legs = byWorld.get(world);
  if (legs === undefined) {
    legs = new WalkLegs(world);
    byWorld.set(world, legs);
  }
  return legs;
}

/** The legs kept for `world`, or null while nothing takes its snapshots, whose walkers then write every
 *  step seen. */
export function walkLegsOf(world: World): WalkLegs | null {
  return byWorld.get(world) ?? null;
}

/** A position {@link positionAt} hands out. */
export interface TickPosition {
  readonly x: Fixed;
  readonly y: Fixed;
}

/** Where a walk leg's derivation last stood, kept per read view so a reader asking tick after tick pays
 *  one step a tick, and the same tick nothing. */
interface Derived {
  tick: number;
  x: Fixed;
  y: Fixed;
  landed: boolean;
  out: TickPosition | null;
}

const derivations = new WeakMap<object, Derived>();
const stepped = { x: 0 as Fixed, y: 0 as Fixed };

/**
 * The position a snapshot's `Position` read view stands for at `tick`: a walker's derived along its leg
 * (exactly the sim's at that tick), anyone else's as carried; null for a malformed value. The result is
 * shared per view and tick: read it, do not keep it past the tick. A fractional `tick` reads the whole
 * tick before it, so the shared derivation only ever stands on whole steps.
 */
export function positionAt(position: unknown, tick: number): TickPosition | null {
  if (typeof position !== 'object' || position === null) return null;
  const view = position as Partial<Record<keyof WalkLegView, unknown>>;
  if (typeof view.x !== 'number' || typeof view.y !== 'number') return null;
  const whole = Math.floor(tick);
  if (typeof view.at !== 'number' || whole <= view.at || !isLegRule(view)) return position as TickPosition;
  let derived = derivations.get(position);
  if (derived === undefined || derived.tick > whole) {
    derived = { tick: view.at, x: view.x as Fixed, y: view.y as Fixed, landed: false, out: null };
    derivations.set(position, derived);
  }
  if (derived.tick < whole) {
    if (!derived.landed) {
      stepped.x = derived.x;
      stepped.y = derived.y;
      for (let t = derived.tick + 1; t <= whole; t++) {
        if (stepWalkLeg(stepped, view, t)) {
          derived.landed = true;
          break;
        }
      }
      if (stepped.x !== derived.x || stepped.y !== derived.y) derived.out = null;
      derived.x = stepped.x;
      derived.y = stepped.y;
    }
    derived.tick = whole;
  }
  derived.out ??= { x: derived.x, y: derived.y };
  return derived.out;
}

function isLegRule(view: Partial<Record<keyof WalkLegView, unknown>>): view is WalkLegView {
  return (
    typeof view.toX === 'number' &&
    typeof view.toY === 'number' &&
    optionalNumber(view.endsAt) &&
    optionalNumber(view.pace) &&
    optionalNumber(view.cap)
  );
}

function optionalNumber(value: unknown): boolean {
  return value === undefined || typeof value === 'number';
}

/** `components` with a walker's Position read view replaced by `{ x, y }` where it stands at `tick`, for a
 *  reader that compares or prints positions: two views of one stretch of walk may anchor it differently. */
export function componentsAtTick(
  components: Readonly<Record<string, unknown>>,
  tick: number,
): Readonly<Record<string, unknown>> {
  const position = components.Position;
  if (typeof position !== 'object' || position === null || !('at' in position)) return components;
  const at = positionAt(position, tick);
  return at === null ? components : { ...components, Position: { x: at.x, y: at.y } };
}

/** Tiles a walker may stand from its `Position` read view's `{ x, y }` while it walks the leg the view
 *  announces, 0 for anyone else: the leg's span, and half a column for the row stagger's bend. */
export function walkLegReach(position: unknown): number {
  if (typeof position !== 'object' || position === null) return 0;
  const view = position as Partial<Record<keyof WalkLegView, unknown>>;
  if (typeof view.at !== 'number' || typeof view.x !== 'number' || typeof view.y !== 'number') return 0;
  if (typeof view.toX !== 'number' || typeof view.toY !== 'number') return 0;
  const span = Math.max(Math.abs(view.toX - view.x), Math.abs(view.toY - view.y));
  return span / ONE + STAGGER_BEND_TILES;
}

/** The most the row stagger bends a straight step sideways off its endpoints' box, in tiles. */
const STAGGER_BEND_TILES = 0.5;
