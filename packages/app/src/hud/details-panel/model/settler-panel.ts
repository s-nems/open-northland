import { jobCanPray } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { indoorHouseOf } from '@open-northland/render';
import { entityById, type WorldSnapshot } from '@open-northland/sim';
import { givenNameOf, isRenamable, settlerName } from '@open-northland/world/game/character-names/index';
import { jobDisplayName } from '@open-northland/world/game/names';
import {
  childAgeYearsOf,
  childOrderWaitOf,
  hasPosition,
  isAnimalForm,
  isFemale,
  isPlayerControllable,
  isVehicle,
  learningGateOf,
  lostGoalOf,
  needsRuleEnabled,
  num,
  ownerPlayerOf,
  regeneratesInWorld,
  type SnapshotEntity,
  stanceModeOf,
} from '@open-northland/world/game/snapshot/index';
import { ownedByAnotherSeat, pickableSeat } from '@open-northland/world/game/viewer-seat';
import type { PanelBar } from './bars.js';
import {
  animalFormSpeciesName,
  type Comp,
  foreignOwnerLine,
  goodDef,
  goodLabel,
  playedJobIn,
  type UnitPanelModelContext,
} from './context.js';
import {
  type ExperienceRowModel,
  experienceRows,
  type SettlerState,
  satisfactionBars,
  settlerStatus,
} from './settler.js';
import { type EquipRow, equipmentRows } from './settler-equipment.js';
import {
  familyModel,
  homeRow,
  type RefusableOrders,
  type SeatControl,
  type SettlerFamilyModel,
  type SettlerRole,
  type SettlerSeatRow,
  type SettlerWorkAreaRow,
  type SettlerWorkplaceRow,
  settlerRole,
  workAreaRow,
  workplaceRow,
} from './settler-household.js';
import { type UnlockProgressRowModel, unlockProgressRows } from './settler-unlocks.js';
import { type SettlerVehicleRow, vehicleRow } from './settler-vehicle.js';
import { type SettlerProductionModel, type SettlerWorkModel, settlerWork } from './settler-work.js';
import { type TradePanelModel, tradePanelModel } from './trade.js';
import { workStatusDetail } from './work-status.js';

/** The good a settler carries, for the status line's "carrying" well. */
export interface CarriedGoodModel {
  readonly goodId?: string;
  readonly label: string;
  readonly amount: number;
}

/** The status line: the live state, its detail after a dot, and what the person carries. */
export interface SettlerStatusModel {
  readonly state: SettlerState;
  readonly label: string;
  readonly detail: string | null;
  /** A tradesman standing idle or waiting for its workshop, or anyone lost: the line reads amber. */
  readonly trouble: boolean;
  /** The node a cut-off settler's refused way led to, which the strip's jump centres on, also through its
   *  meals and errands; another seat's goal stays its own. Null offers no jump. */
  readonly lostGoal: number | null;
  readonly carrying: CarriedGoodModel | null;
}

/** A builder's road or wall run, which the player started by putting it on such a site by hand. */
export type BuildRunKind = 'roads' | 'walls';

function buildRunOf(comps: Comp): BuildRunKind | null {
  const kind = (comps.BuildMode as { kind?: unknown } | undefined)?.kind;
  return kind === 'roads' || kind === 'walls' ? kind : null;
}

export interface SettlerMilitaryModel {
  /** The `MILITARY_MODE`, null before the sim stamped one. */
  readonly stance: number | null;
  /** Whether the soldier leaves its post to eat and sleep (no `NoRegeneration`). */
  readonly regeneration: boolean;
}

/** The selected person's panel. A null section is not shown. */
export interface SettlerPanelModel extends RefusableOrders {
  readonly kind: 'settler';
  readonly entityId: number;
  readonly name: string;
  readonly profession: string;
  /** The trade the kicker browses by; null for a person without one. */
  readonly jobType: number | null;
  readonly role: SettlerRole;
  /** Another seat's person: trade, name, owner line, state, health and workplace, no controls. */
  readonly foreign: boolean;
  /** The building the person has stepped into, which the portrait frames instead; null out of doors. */
  readonly inside: number | null;
  /** The vehicle the person rides, which the portrait frames instead; null on foot. */
  readonly aboard: SettlerAboard | null;
  /** The name the player gave the person, empty for none, when they may rename it; null keeps the
   *  name read-only. */
  readonly rename: { readonly given: string } | null;
  /** The owner line: another seat's owner and stance, or a child's age; null when it says nothing. */
  readonly meta: string | null;
  readonly status: SettlerStatusModel;
  /** Health, then the need bars the person carries. */
  readonly bars: readonly PanelBar[];
  readonly workplace: SettlerWorkplaceRow | null;
  readonly workArea: SettlerWorkAreaRow | null;
  /** The road or wall run a builder is on; null for another seat's person. */
  readonly buildRun: BuildRunKind | null;
  readonly home: SettlerSeatRow | null;
  readonly vehicle: SettlerVehicleRow | null;
  readonly family: SettlerFamilyModel | null;
  readonly production: SettlerProductionModel | null;
  readonly military: SettlerMilitaryModel | null;
  readonly trade: TradePanelModel | null;
  /** The current trade's tracks first; empty for a person the panel shows none. */
  readonly experience: readonly ExperienceRowModel[];
  readonly upcomingUnlocks: readonly UnlockProgressRowModel[];
  /** The equipment rows, empty for a woman, a child and another seat's person. */
  readonly equipmentRows: readonly EquipRow[];
}

function metaLine(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  ent: SnapshotEntity,
  foreign: boolean,
  role: SettlerRole,
): string | null {
  const copy = messages().hud;
  if (foreign) {
    const tribeId = num((ent.components.Settler as { tribe?: unknown } | undefined)?.tribe);
    return foreignOwnerLine(ctx, ownerPlayerOf(ent), tribeId);
  }
  if (role !== 'child') return null;
  // `Age` is the sim's marker for a settler still growing up, dropped at adulthood.
  const years = childAgeYearsOf(snapshot, ent);
  return years === undefined ? null : formatMessage(copy.age, { years });
}

function carriedGood(ctx: UnitPanelModelContext, comps: Comp): CarriedGoodModel | null {
  const carry = comps.Carrying as { goodType?: unknown; amount?: unknown } | undefined;
  const goodType = num(carry?.goodType);
  if (goodType === undefined) return null;
  const id = goodDef(ctx, goodType)?.id;
  return {
    label: goodLabel(ctx, goodType),
    amount: num(carry?.amount) ?? 0,
    ...(id !== undefined ? { goodId: id } : {}),
  };
}

/** The state's words, agreeing with the person's sex where the wording does. */
function statusLabel(state: SettlerState, female: boolean): string {
  const line = messages().hud.statuses[state];
  if (typeof line === 'string') return line;
  return female ? line.she : line.he;
}

/**
 * The detail after the state's dot: a lesson's progress, a trader's destination, the product being
 * made, the reason a tradesman stands idle or a settler stands lost, or a wife her held child order.
 * The product and the idle reason are the sim's `workStatus` reading for the settler's workplace.
 */
function statusDetail(
  ctx: UnitPanelModelContext,
  ent: SnapshotEntity,
  state: SettlerState,
  role: SettlerRole,
  work: SettlerWorkModel,
  trade: TradePanelModel | null,
  animal: boolean,
): string | null {
  const copy = messages().hud.settlerPanel;
  if (state === 'lost') {
    // A post beyond the signposts keeps its reason, which says how to mend it.
    const reach = ctx.workStatus?.(ent.id)?.kind === 'workplaceOutOfReach';
    return reach ? copy.idleReasons.workplaceOutOfReach : copy.lostDetail;
  }
  if (animal) return null;
  if (work.lesson !== null) return work.lesson;
  const heading = trade?.stops.find((stop) => stop.heading);
  if (heading !== undefined && state === 'walking') {
    return formatMessage(copy.towards, { place: heading.label });
  }
  const idle = state === 'idle' || state === 'awaitingWorkplace';
  const wait = childOrderWaitOf(ent);
  if (idle && wait !== undefined) return messages().userMessages.familyBlocked.short[wait];
  const status = ctx.workStatus?.(ent.id);
  if (status === undefined) return idle && role === 'civilian' ? copy.idleReasons.noJob : null;
  if (status.kind === 'crafting') return state === 'working' ? goodLabel(ctx, status.goodType) : null;
  // A missing economy diagnosis is not a problem for roles that do not operate a trade.
  if (
    role !== 'worker' &&
    role !== 'civilian' &&
    status.kind === 'unknown' &&
    status.reason === 'unsupportedWorkplace'
  )
    return null;
  return idle ? workStatusDetail(ctx, status) : null;
}

/** A vehicle a person rides, and the ship that vehicle is carried on, if any. */
export interface SettlerAboard {
  readonly vehicle: number;
  readonly carrier: number | null;
}

/** A rider stands nowhere on the map: one with a `Position` still walks to the vehicle's door. */
function aboardOf(snapshot: WorldSnapshot, ent: SnapshotEntity): SettlerAboard | null {
  if (hasPosition(ent)) return null;
  const vehicleId = num((ent.components.Rider as { vehicle?: unknown } | undefined)?.vehicle);
  const vehicle = vehicleId === undefined ? undefined : entityById(snapshot, vehicleId);
  if (vehicle === undefined || !isVehicle(vehicle)) return null;
  const carrierId = num((vehicle.components.Vehicle as { carrier?: unknown }).carrier);
  const carrier = carrierId === undefined ? undefined : entityById(snapshot, carrierId);
  return { vehicle: vehicle.id, carrier: carrier !== undefined && isVehicle(carrier) ? carrier.id : null };
}

export function settlerPanelModel(
  ctx: UnitPanelModelContext,
  snapshot: WorldSnapshot,
  ent: SnapshotEntity,
): SettlerPanelModel {
  const comps = ent.components as Comp;
  const animal = isAnimalForm(ent);
  const jobType = animal ? undefined : playedJobIn(ctx, ent);
  const role = settlerRole(ctx, ent);
  const seat = ctx.viewer === undefined ? null : pickableSeat(ctx.viewer);
  const owner = ownerPlayerOf(ent);
  const foreign = ownedByAnotherSeat(owner, seat);
  const controllable = !foreign && isPlayerControllable(ent);
  const control: SeatControl = controllable ? true : messages().hud.settlerPanel.scripted;
  const learningGate = learningGateOf(snapshot, ent);
  const work = settlerWork(ctx, snapshot, comps, learningGate);
  const trade = foreign || animal ? null : tradePanelModel(ctx, snapshot, ent.id);
  const state = settlerStatus(ctx, snapshot, ent.id, comps);
  const awaitsOrders = state === 'idle' && ctx.workStatus?.(ent.id)?.kind === 'awaitingOrders';
  const status: SettlerStatusModel = {
    state,
    label: statusLabel(state, isFemale(ent)),
    detail: statusDetail(ctx, ent, state, role, work, trade, animal),
    trouble:
      !animal &&
      (state === 'lost' ||
        (!awaitsOrders &&
          (state === 'idle' || state === 'awaitingWorkplace') &&
          (role === 'worker' || role === 'civilian'))),
    // Off `LostWay`, not the state, so the jump agrees with the goal the map marks.
    lostGoal: foreign ? null : (lostGoalOf(ent) ?? null),
    carrying: carriedGood(ctx, comps),
  };
  const hero = role === 'hero';
  const bars = satisfactionBars(
    ent,
    snapshot.tick,
    needsRuleEnabled(snapshot) && !foreign,
    !hero,
    jobCanPray(ctx.jobs, jobType ?? null),
  );
  const base = {
    kind: 'settler' as const,
    entityId: ent.id,
    name: settlerName(ctx, ent),
    profession: animal ? (animalFormSpeciesName(ctx, ent) ?? '') : jobDisplayName(ctx, jobType),
    jobType: jobType ?? null,
    role,
    foreign,
    inside: indoorHouseOf(snapshot, comps),
    aboard: aboardOf(snapshot, ent),
    meta: metaLine(ctx, snapshot, ent, foreign, role),
    status,
    bars,
  };
  if (animal) {
    // The person's trade and household wait stashed away; the form shows its name and species only.
    return {
      ...base,
      rename: null,
      workplace: null,
      workArea: null,
      buildRun: null,
      home: null,
      vehicle: null,
      family: null,
      production: null,
      military: null,
      trade: null,
      experience: [],
      upcomingUnlocks: [],
      equipmentRows: [],
    };
  }
  if (foreign) {
    return {
      ...base,
      rename: null,
      workplace:
        work.place === null
          ? null
          : { target: work.place, assign: null, remove: null, flag: false, centreFlag: null },
      workArea: null,
      buildRun: null,
      home: null,
      vehicle: null,
      family: null,
      production: null,
      military: null,
      trade: null,
      experience: [],
      upcomingUnlocks: [],
      equipmentRows: [],
    };
  }
  // A woman and a child hold no trade to train in.
  const trains = role !== 'woman' && role !== 'child';
  const workArea = role === 'worker' ? workAreaRow(ctx, snapshot, ent, control) : null;
  return {
    ...base,
    rename: isRenamable(ent) ? { given: givenNameOf(ent) } : null,
    workplace: role === 'worker' ? workplaceRow(ctx, ent, work.place, control, workArea !== null) : null,
    workArea,
    buildRun: buildRunOf(comps),
    home: homeRow(ctx, snapshot, ent, role, control),
    vehicle: vehicleRow(ctx, snapshot, ent, role, control),
    family: familyModel(ctx, snapshot, ent, role, controllable),
    production: work.production,
    military:
      role === 'soldier' || hero
        ? { stance: stanceModeOf(ent) ?? null, regeneration: regeneratesInWorld(ent) }
        : null,
    trade,
    experience: trains ? experienceRows(ctx, comps) : [],
    upcomingUnlocks: trains ? unlockProgressRows(ctx, comps, learningGate) : [],
    equipmentRows: equipmentRows(ctx, comps),
  };
}
