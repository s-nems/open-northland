import { START_POSITIONS_SECTION } from '@open-northland/data';
import {
  computerSeats,
  type RuleId,
  type ScriptDocument,
  type Seat,
  type TextId,
} from '@open-northland/data/map-format';
import type { Change, History, RecordChange } from '../history/index.js';
import { type EditorTerrain, type MapContent, type MapModel, NO_OBJECT } from '../model/index.js';
import { setWithheldSeat, switchDeathDrops } from '../rules/modules/death-drops.js';
import { setGearSeat, switchGearSchedule } from '../rules/modules/gear.js';
import { deleteHero, switchHeroes } from '../rules/modules/heroes.js';
import type { ModuleEdit, ModuleName } from '../rules/modules/module.js';
import { switchSiege } from '../rules/modules/siege.js';
import { deleteSiegeRow } from '../rules/modules/siege-rows.js';
import { clearSeat } from '../rules/script/delete.js';
import { scriptIndex } from '../rules/script/used-by.js';
import { recordsSwap } from '../texts/records.js';
import { textUses } from '../texts/uses.js';
import { isBlankPlan, planOf, seatEligibility } from './control.js';
import { commitPlayersEdit, type PlayersEdit, playerStep, scriptSwap } from './edit.js';
import { removalEffects, withoutUnits } from './units.js';

type Unit = ScriptDocument['units'][number];
type Group = ScriptDocument['groups'][number];

/** The add-ons that name seats. */
type SeatModule = Extract<ModuleName, 'siege' | 'gearSchedule' | 'heroes' | 'deathDrops'>;

/** What an add-on loses with a seat: the whole add-on, switched off, or `count` of its rows (the siege's
 *  targets, the heroes) or the seat's place in its list. */
export interface ModuleLoss {
  readonly module: SeatModule;
  readonly off: boolean;
  readonly count: number;
}

/** What deleting a seat takes with it, which the author is told before. */
export interface SeatLosses {
  /** The seat's units by kind. */
  readonly units: Readonly<Record<Unit['kind'], number>>;
  /** Its walls and gates, the landscape objects that have an owner. */
  readonly objects: number;
  /** The groups its units leave without a member. */
  readonly emptied: readonly Group[];
  /** The links other units hold to its units: family links, homes, workplaces, crews. */
  readonly links: number;
  /** The trade offers of the groups its buildings leave without a building. */
  readonly offers: number;
  /** The rules with a field that names the seat, in run order: those fields go empty. */
  readonly rules: readonly RuleId[];
  /** The conditions and tasks of other seats' plans that name it: they then name a seat the map lacks. */
  readonly planLines: number;
  /** Its start papers and map ban rows, and a converted map's start positions of it. */
  readonly papers: number;
  readonly bans: number;
  readonly startPositions: number;
  /** Whether it is the last seat a person may take: the map then plays only once another is added. */
  readonly lastPerson: boolean;
  /** Whether it held a computer plan that is not blank. */
  readonly plan: boolean;
  readonly modules: readonly ModuleLoss[];
}

/** A seat's deletion: the documents it makes, the nodes of the main map whose objects it takes away and
 *  what goes. */
export type SeatDeletion = PlayersEdit & { readonly objects: readonly number[]; readonly lost: SeatLosses };

/** The parts of the map model a seat's deletion touches. */
const DELETE_PARTS = ['seats', 'units', 'rules'] as const;

const NO_UNITS: Readonly<Record<Unit['kind'], number>> = {
  building: 0,
  person: 0,
  animal: 0,
  vehicle: 0,
  signpost: 0,
};

/**
 * The main map without seat `seat` (UI.md "Deleting"), as one step: its roster row, its attitudes and
 * their locks, its lobby rows, start papers, map bans and plan, its units with every link other units
 * hold to them, its walls and gates, the trade offers of the groups its buildings leave without a
 * building, a converted map's start positions of it, and its name's texts where nothing else names
 * them. Every rule field that names it goes
 * empty; the siege loses the targets it is in, or goes off with its stronghold; the gear schedule and
 * the death drops leave it out, and its heroes go; an add-on that would keep no seat or hero goes off.
 * No other seat's number changes. A seat the roster lacks deletes nothing.
 */
export function deleteSeat(map: MapContent, seat: Seat): SeatDeletion {
  const step = playerStep('deleteSeat', { seat });
  const { script, strings, terrain } = map.main;
  const entry = script.seats.find((row) => row.seat === seat);
  if (entry === undefined) return { step, swaps: [], objects: [], lost: losses(script, seat, [], []) };
  const objects = ownedObjects(terrain, seat);

  const modules = withoutSeatInModules(script, seat);
  const ids = new Set(script.units.filter((unit) => unit.seat === seat).map((unit) => unit.id));
  const traded = tradedGroupsLeft(script, ids);
  const kept = withoutUnits(modules.script, ids);
  const groups = kept.groups.map((group) =>
    group.kind === 'buildings' && traded.has(group.id) ? withoutTrades(group) : group,
  );
  const cleared = clearSeat({ ...kept, groups }, seat).script;
  const { lobby, start } = cleared;
  const next: ScriptDocument = {
    ...cleared,
    seats: cleared.seats.filter((row) => row.seat !== seat),
    relations: cleared.relations.filter((row) => row.from !== seat && row.to !== seat),
    relationLocks: cleared.relationLocks.filter((row) => row.a !== seat && row.b !== seat),
    ...(lobby === undefined
      ? {}
      : {
          lobby: {
            ...lobby,
            offers: lobby.offers.filter((row) => row.seat !== seat),
            hidden: lobby.hidden.filter((each) => each !== seat),
          },
        }),
    start: {
      ...start,
      papers: start.papers.filter((row) => row.seat !== seat),
      permissions: start.permissions.filter((row) => row.seat !== seat),
    },
    computer: cleared.computer.filter((row) => row.seat !== seat),
    unparsed: cleared.unparsed.filter((line) => !startPositionOf(line, seat)),
  };
  const named = textUses({ ...map.main, script: next });
  const records = new Map<TextId, RecordChange>();
  for (const text of [entry.name, entry.shortName]) {
    const before = text === undefined ? undefined : strings.texts[text];
    if (text !== undefined && before !== undefined && !named.has(text))
      records.set(text, { before, after: undefined });
  }
  return {
    step,
    swaps: [
      scriptSwap(script, next, DELETE_PARTS),
      ...(records.size === 0 ? [] : [recordsSwap(null, strings, records)]),
    ],
    objects,
    lost: losses(script, seat, objects, modules.lost, traded),
  };
}

/**
 * Puts `deletion` in place as one undo step of the Players stage: its documents, then the walls and gates
 * it takes off the main map's terrain. Refuses a deletion made from other documents than those in
 * place, before it changes anything.
 */
export function commitSeatDeletion(model: MapModel, history: History, deletion: SeatDeletion): void {
  history.begin(deletion.step);
  try {
    commitPlayersEdit(model, history, deletion);
    if (deletion.objects.length === 0) return;
    const edit = model.editTerrain(null);
    let change: Change | null = null;
    try {
      for (const node of deletion.objects) edit.set('objectType', node, NO_OBJECT);
    } finally {
      change = edit.finish({ name: deletion.step, stage: 'players' });
    }
    if (change !== null) history.record(change);
  } finally {
    history.end();
  }
}

/** The nodes of `terrain` whose object `seat` owns: its walls and gates. */
function ownedObjects(terrain: EditorTerrain, seat: Seat): number[] {
  const nodes: number[] = [];
  const owners = terrain.lanes.objectOwner;
  for (let node = 0; node < owners.length; node++) if (owners[node] === seat) nodes.push(node);
  return nodes;
}

/** Whether `line` is a converted map's start position of `seat`, which no reader takes. */
const startPositionOf = (line: ScriptDocument['unparsed'][number], seat: Seat): boolean =>
  line.section === START_POSITIONS_SECTION && line.values[0] === String(seat);

/** The groups of buildings with trade offers that hold a building of `ids` and none besides. */
function tradedGroupsLeft(script: ScriptDocument, ids: ReadonlySet<string>): ReadonlySet<string> {
  const left = new Set<string>();
  const kept = new Set<string>();
  for (const unit of script.units) {
    if (unit.kind !== 'building' || unit.group === undefined) continue;
    (ids.has(unit.id) ? left : kept).add(unit.group);
  }
  const traded = script.groups.filter(
    (group) =>
      group.kind === 'buildings' &&
      (group.trades?.length ?? 0) > 0 &&
      left.has(group.id) &&
      !kept.has(group.id),
  );
  return new Set(traded.map((group) => group.id));
}

function withoutTrades(group: Extract<Group, { kind: 'buildings' }>): Group {
  const { trades: _, ...rest } = group;
  return rest;
}

/** What deleting `seat` from `script` takes, the nodes of its walls and gates `objects`, the add-ons'
 *  losses `modules` and the groups `traded` whose offers go given. */
function losses(
  script: ScriptDocument,
  seat: Seat,
  objects: readonly number[],
  modules: readonly ModuleLoss[],
  traded: ReadonlySet<string> = new Set(),
): SeatLosses {
  const own = script.units.filter((unit) => unit.seat === seat);
  const units = { ...NO_UNITS };
  for (const unit of own) units[unit.kind] += 1;
  const effects = removalEffects(script, new Set(own.map((unit) => unit.id)));
  const offers = script.groups.reduce(
    (sum, group) =>
      sum + (group.kind === 'buildings' && traded.has(group.id) ? (group.trades?.length ?? 0) : 0),
    0,
  );
  const rules = new Set<RuleId>();
  for (const use of scriptIndex({ script }).usesOf(seat)) if (use.where === 'line') rules.add(use.rule);
  const planLines = script.computer
    .filter((row) => row.seat !== seat)
    .reduce((sum, row) => sum + computerSeats(row).filter(({ value }) => value === seat).length, 0);
  const plan = planOf(script, seat);
  const claimable = script.seats.filter((entry) => seatEligibility(script, entry).claimable);
  return {
    units,
    objects: objects.length,
    emptied: effects.emptied,
    links: effects.links,
    offers,
    rules: [...rules],
    planLines,
    papers: script.start.papers.filter((row) => row.seat === seat).length,
    bans: script.start.permissions.filter((row) => row.seat === seat).length,
    startPositions: script.unparsed.filter((line) => startPositionOf(line, seat)).length,
    lastPerson: claimable.length === 1 && claimable[0]?.seat === seat,
    plan: plan !== undefined && !isBlankPlan(plan),
    modules,
  };
}

/** The script of `edit` where the edit was taken, or with the module switched off where the edit refused,
 *  since the module would keep no seat or row. */
function orOff(
  edit: ModuleEdit<string>,
  off: () => ModuleEdit<string>,
): { readonly script: ScriptDocument; readonly off: boolean } {
  return edit.refused === null ? { script: edit.script, off: false } : { script: off().script, off: true };
}

/** `script` with `seat` taken out of every add-on that names it, and what each lost. */
function withoutSeatInModules(
  script: ScriptDocument,
  seat: Seat,
): { readonly script: ScriptDocument; readonly lost: readonly ModuleLoss[] } {
  const lost: ModuleLoss[] = [];
  let next = script;
  const { siege, gearSchedule, heroes, deathDrops } = script.modules;
  if (siege !== undefined) {
    if (siege.stronghold.seat === seat) {
      next = switchSiege(next, null).script;
      lost.push({ module: 'siege', off: true, count: 0 });
    } else {
      const rows = siege.attacks.targets.flatMap((target, at) =>
        target.seat === seat || target.raider === seat ? [at] : [],
      );
      let off = false;
      // From the last, so each row's index still names it.
      for (const row of rows.reverse()) {
        if (off) break;
        const done = orOff(deleteSiegeRow(next, { table: 'targets' }, row), () => switchSiege(next, null));
        next = done.script;
        off = done.off;
      }
      if (rows.length > 0) lost.push({ module: 'siege', off, count: rows.length });
    }
  }
  if (gearSchedule?.seats.includes(seat) === true) {
    const done = orOff(setGearSeat(next, seat, false), () => switchGearSchedule(next, null));
    next = done.script;
    lost.push({ module: 'gearSchedule', off: done.off, count: 1 });
  }
  if (heroes !== undefined) {
    const rows = heroes.placed.flatMap((hero, at) => (hero.seat === seat ? [at] : []));
    let off = false;
    for (const row of rows.reverse()) {
      if (off) break;
      const done = orOff(deleteHero(next, row), () => switchHeroes(next, null));
      next = done.script;
      off = done.off;
    }
    if (rows.length > 0) lost.push({ module: 'heroes', off, count: rows.length });
  }
  if (deathDrops?.withheldSeats.includes(seat) === true) {
    const done = orOff(setWithheldSeat(next, seat, false), () => switchDeathDrops(next, null));
    next = done.script;
    lost.push({ module: 'deathDrops', off: done.off, count: 1 });
  }
  return { script: next, lost };
}
