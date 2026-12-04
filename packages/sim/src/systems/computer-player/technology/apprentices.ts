import {
  Building,
  JobAssignment,
  learningSlowdownFactor,
  playerPlacementTribes,
  professionProgressionEnabled,
  Settler,
  SettlerProgress,
} from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { buildingTypeByContentId, goodTypeByContentId } from '../../ai-shared/content-lookup.js';
import { homeBuildings, homeSettlers } from '../../ai-shared/home-roster.js';
import { isAllocatableMan } from '../../ai-shared/workforce/pool.js';
import type { SystemContext } from '../../context.js';
import { heldGatherGood } from '../../economy/gather-goods.js';
import { liveWorkFlag } from '../../economy/work-flag.js';
import { goodEnabled, jobEnabled, neededRepeats, requirementRepeats } from '../../progression/index.js';
import { seatBaseOf } from '../base.js';
import { DEFAULT_BUILD_ORDER, lineStatuses, seatBuildOrder } from '../build-order/index.js';
import type { LineStatuses } from '../build-order/order/entries.js';
import { type BuildOrder, type BuildOrderEntry, isLaneEntry } from '../build-order/order/entries.js';
import { computerProfileOf } from '../difficulty.js';
import { technologyReach } from './reach.js';
import {
  type CreditedTrack,
  type DiscoveryGate,
  type TechnologyTable,
  technologyTable,
} from './requirements.js';

/** How many unmet steps of each line, from its first, the seat earns the discoveries of ahead of time
 *  (authored): the line's own lookahead and one step more, so a step's trade is mostly earned by the
 *  time its line reaches it. */
export const APPRENTICE_LOOKAHEAD_STEPS = 4;

const NO_APPRENTICES: ReadonlySet<Entity> = new Set();

/**
 * The seat's apprentices this decision: for each discovery the next {@link APPRENTICE_LOOKAHEAD_STEPS}
 * unmet steps of every line still lack (a house row's job or good, a collector step's good, and the
 * discoveries those wait on in turn), the man of an enabling trade on the crediting work now that the
 * discovery's rows credit most, ascending id on ties. Each is pinned on that work, never
 * released, retired, promoted or reposted, until he crosses the threshold, when the discovery is made
 * and drops out of the set. Derived from live state, so it needs no save and survives a reload. Empty
 * while the match's progression toggle is off or the seat's tribe has no technology table.
 */
export function seatApprentices(
  world: World,
  ctx: SystemContext,
  player: number,
  order: BuildOrder,
  statuses: LineStatuses,
): ReadonlySet<Entity> {
  const missing = missingDiscoveries(world, ctx, player, order, statuses);
  if (missing.length === 0) return NO_APPRENTICES;
  const pinned = new Set<Entity>();
  for (const { man } of pickApprentices(world, ctx, player, missing).values()) pinned.add(man);
  return pinned;
}

/** A discovery the next steps lack, with the content id of the step's building or collector good that
 *  first asked for it. */
interface MissingDiscovery {
  readonly gate: DiscoveryGate;
  readonly opens: string;
}

/** The discoveries {@link seatApprentices} earns ahead of time, in the order the lines ask for them. */
function missingDiscoveries(
  world: World,
  ctx: SystemContext,
  player: number,
  order: BuildOrder,
  statuses: LineStatuses,
): readonly MissingDiscovery[] {
  if (!professionProgressionEnabled(world)) return [];
  const tribe = playerPlacementTribes(world, player)?.[0];
  const table = tribe === undefined ? null : technologyTable(ctx.content, tribe);
  const reach = technologyReach(world, ctx, player, statuses);
  if (tribe === undefined || table === null || reach === null) return [];
  const missing: MissingDiscovery[] = [];
  const seen = new Set<DiscoveryGate>();
  let opens = '';
  const want = (gate: DiscoveryGate | undefined): void => {
    if (gate === undefined || seen.has(gate)) return;
    seen.add(gate);
    const enabled = gate.kind === 'job' ? jobEnabled : goodEnabled;
    if (enabled(world, ctx, player, tribe, gate.typeId) || !reach.target(gate.kind, gate.typeId)) return;
    missing.push({ gate, opens });
    // What the gate waits on: an enabling trade not discovered yet, the goods its gatherers must be let
    // gather (the iron the future smith digs) and the trade a crediting workshop employs.
    if (!gate.enablingJobs.some((job) => jobEnabled(world, ctx, player, tribe, job)))
      for (const job of gate.enablingJobs) want(table.jobs.get(job));
    for (const row of gate.needs) {
      for (const { job, work } of row.tracks) {
        if (work.kind === 'gather') for (const good of work.goods) want(table.goods.get(good));
        if (job !== null) want(table.jobs.get(job));
      }
    }
  };
  for (let i = 0; i < order.lines.length; i++) {
    const line = order.lines[i];
    if (line === undefined) continue;
    const lineStatus = statuses.get(line.id) ?? [];
    let ahead = 0;
    for (let step = 0; step < line.steps.length; step++) {
      const entry = line.steps[step] as BuildOrderEntry;
      if (isLaneEntry(entry) || lineStatus[step] !== 'unmet') continue;
      opens = stepContentId(entry);
      const gates = stepGates(ctx, table, entry);
      for (let j = 0; j < gates.length; j++) {
        const gate = gates[j] as DiscoveryGate | undefined;
        want(gate);
      }
      if (++ahead >= APPRENTICE_LOOKAHEAD_STEPS) break;
    }
  }
  return missing;
}

/** One discovery a computer seat earns ahead of time, as a debug view shows it. */
export interface ApprenticeView {
  readonly kind: DiscoveryGate['kind'];
  readonly typeId: number;
  /** The content id of the building or collector good of the step that first asked for it. */
  readonly opens: string;
  /** The man pinned on its crediting work, null while no man of an enabling trade is on that work. */
  readonly man: Entity | null;
  /** The repeats his experience credits toward it. */
  readonly repeats: number;
}

/**
 * What {@link seatApprentices} would pick for `player` now, discovery by discovery, under the seat's
 * own build order. A pure read for a debug view: it issues no command and writes no state.
 */
export function seatApprenticeViews(
  world: World,
  ctx: SystemContext,
  player: number,
): readonly ApprenticeView[] {
  if (seatBaseOf(world, ctx, player) === null) return [];
  const order = seatBuildOrder(world, ctx, player, DEFAULT_BUILD_ORDER, computerProfileOf(world, player));
  const statuses = lineStatuses(world, ctx, player, homeBuildings(world, ctx, player), order);
  const missing = missingDiscoveries(world, ctx, player, order, statuses);
  const picked = pickApprentices(world, ctx, player, missing);
  return missing.map(({ gate, opens }) => {
    const best = picked.get(gate);
    return {
      kind: gate.kind,
      typeId: gate.typeId,
      opens,
      man: best?.man ?? null,
      repeats: best?.score ?? 0,
    };
  });
}

/** The content id a step names: its building, or a collector step's good. */
function stepContentId(entry: BuildOrderEntry): string {
  switch (entry.kind) {
    case 'place':
    case 'upgrade':
      return entry.building;
    case 'collector':
      return entry.good;
    case 'towerCoverage':
    case 'storeCoverage':
    case 'housing':
      return '';
  }
}

/** The discovery gates a step's building row or collector good names. */
function stepGates(
  ctx: SystemContext,
  table: TechnologyTable,
  entry: BuildOrderEntry,
): readonly (DiscoveryGate | undefined)[] {
  switch (entry.kind) {
    case 'place':
    case 'upgrade': {
      const type = buildingTypeByContentId(ctx.content, entry.building);
      const row = type === undefined ? undefined : table.houses.get(type.typeId);
      return row === undefined ? [] : [...row.jobs, ...row.goods];
    }
    case 'collector': {
      const good = goodTypeByContentId(ctx.content, entry.good);
      return good === undefined ? [] : [table.goods.get(good.typeId)];
    }
    case 'towerCoverage':
    case 'storeCoverage':
    case 'housing':
      return [];
  }
}

interface Candidate {
  readonly man: Entity;
  readonly score: number;
}

/** One apprentice per gate, from one walk over the seat's settlers. */
function pickApprentices(
  world: World,
  ctx: SystemContext,
  player: number,
  missing: readonly MissingDiscovery[],
): ReadonlyMap<DiscoveryGate, Candidate> {
  const best = new Map<DiscoveryGate, Candidate>();
  const tracks = ctx.content.jobExperience;
  const slowdown = learningSlowdownFactor(world);
  const settlers = homeSettlers(world, ctx, player);
  for (let i = 0; i < settlers.length; i++) {
    const e = settlers[i] as Entity;
    if (!isAllocatableMan(world, ctx, e)) continue;
    const job = world.get(e, Settler).jobType;
    if (job === null) continue;
    let work: CurrentWork | undefined;
    const { experience } = world.get(e, SettlerProgress);
    for (let j = 0; j < missing.length; j++) {
      const { gate } = missing[j] as MissingDiscovery;
      if (!gate.enablingJobs.includes(job)) continue;
      work ??= currentWork(world, ctx, e);
      const now = work;
      // Only a man on the crediting work is pinned: the force skips every apprentice, so one pinned
      // off it (his farm burned, his flag gone) would idle with nothing to put him back.
      if (!gate.needs.some((row) => row.tracks.some((t) => t.job === job && credits(t, now)))) continue;
      let score = 0;
      for (let k = 0; k < gate.needs.length; k++) {
        const row = gate.needs[k];
        if (row === undefined) continue;
        score += Math.min(
          neededRepeats(row, slowdown),
          requirementRepeats(
            tracks,
            experience,
            row.tracks.map((t) => t.track),
          ),
        );
      }
      const known = best.get(gate);
      // The settler walk ascends by id, so the first of equal scores keeps the post.
      if (known === undefined || score > known.score) best.set(gate, { man: e, score });
    }
  }
  return best;
}

/** What a man works at now: the good his flag holds him to, and the building type employing him. */
interface CurrentWork {
  readonly flagged: boolean;
  readonly gathers: number | undefined;
  readonly workplaceType: number | undefined;
}

function currentWork(world: World, ctx: SystemContext, e: Entity): CurrentWork {
  const workplace = world.tryGet(e, JobAssignment)?.workplace;
  const flagged = liveWorkFlag(world, e) !== undefined;
  return {
    flagged,
    gathers: flagged ? heldGatherGood(world, ctx, e) : undefined,
    workplaceType: workplace === undefined ? undefined : world.tryGet(workplace, Building)?.buildingType,
  };
}

/** Whether `work` credits `track`. */
function credits(track: CreditedTrack, work: CurrentWork): boolean {
  const { work: crediting } = track;
  switch (crediting.kind) {
    case 'gather':
      return (
        (work.flagged &&
          (crediting.goods.length === 0 ||
            (work.gathers !== undefined && crediting.goods.includes(work.gathers)))) ||
        (work.workplaceType !== undefined && crediting.workshops.includes(work.workplaceType))
      );
    case 'hunt':
      return work.workplaceType !== undefined;
    case 'craft':
      return work.workplaceType !== undefined && crediting.workshops.includes(work.workplaceType);
    case 'other':
      return false;
  }
}
