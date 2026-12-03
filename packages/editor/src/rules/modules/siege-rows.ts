import {
  type MapNode,
  type PeopleIndex,
  type Seat,
  SIEGE_BOUNDS,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { jobOfIdentity } from '../../objects/played.js';
import { assertNode, assertWithin, type Bounds } from './module.js';
import { changedRow, type Rows, retimed, rowAt, withoutRow } from './rows.js';
import {
  refusedSiegeEdit,
  type Siege,
  type SiegeEdit,
  type SiegeRefusal,
  type SiegeStep,
  type SiegeTarget,
  siegeEdit,
  siegeOf,
  siegeRoles,
} from './siege.js';

/** A table of the siege form: the soldiers by weapon, the launches, the repeated waves, the targets,
 *  one target's sea landings, the soldiers of the tower garrison. */
export type SiegeTable =
  | { readonly table: 'soldierMix' | 'launches' | 'waves' | 'targets' | 'towers' }
  | { readonly table: 'landings'; readonly target: number };

/** One cell of a table and its new value. A soldier's `job` is the class the content plays him as
 *  under the siege's people, written as the weapon that gives it. A target's seat and raider change
 *  through `setSiegeSeat`, a launch's notice through `setSiegeNotice`. */
export type SiegeCell =
  | {
      readonly table: 'soldierMix' | 'towers';
      readonly row: number;
      readonly column: 'job';
      readonly value: string;
    }
  | { readonly table: 'soldierMix'; readonly row: number; readonly column: 'weight'; readonly value: number }
  | { readonly table: 'towers'; readonly row: number; readonly column: 'count'; readonly value: number }
  | {
      readonly table: 'launches';
      readonly row: number;
      readonly column: 'atSeconds' | 'landPeople' | 'ships';
      readonly value: number;
    }
  | {
      readonly table: 'waves';
      readonly row: number;
      readonly column: 'landPeople' | 'ships';
      readonly value: number;
    }
  | { readonly table: 'targets'; readonly row: number; readonly column: 'march'; readonly value: MapNode }
  | {
      readonly table: 'landings';
      readonly target: number;
      readonly row: number;
      readonly column: 'sea' | 'shore';
      readonly value: MapNode;
    };

/** A number column of the tables: a trade's weight, a tower post's count, a launch's time, an attack's
 *  men on foot and ships. */
export type SiegeNumberColumn = 'weight' | 'count' | 'atSeconds' | 'landPeople' | 'ships';

const {
  spawnMen,
  launchMen,
  mapPoint,
  crew,
  minTowerPosts,
  seconds,
  launches: mostLaunches,
  list,
  minEntries,
  seats: mostTargets,
  jobWeight,
  minJobWeight,
  ships,
} = SIEGE_BOUNDS;

/** The time a new launch takes after the last one: 10:00. Editor design value. */
const NEW_LAUNCH_GAP_SECONDS = 600;

/** The most men an attack may send on foot against each of `targets` seats: the spawn's own cap, and
 *  the cap of one attack shared over the targets. */
function landPeopleMax(targets: number): number {
  return Math.min(spawnMen, Math.floor(launchMen / Math.max(1, targets)));
}

/** The bounds of a number column of `siege`'s tables. */
export function siegeColumnBounds(siege: Siege, column: SiegeNumberColumn): Bounds {
  switch (column) {
    case 'landPeople':
      return { min: 0, max: landPeopleMax(siege.attacks.targets.length) };
    case 'ships':
      return { min: 0, max: ships };
    case 'atSeconds':
      return { min: 0, max: seconds };
    case 'weight':
      return { min: minJobWeight, max: jobWeight };
    case 'count':
      return { min: minTowerPosts, max: crew };
  }
}

/** How a table's rows are read, written and counted, and the steps that add or take a row. */
interface SiegeRows<Row> extends Rows<Row, Siege> {
  readonly add: SiegeStep;
  readonly delete: SiegeStep;
}

function targetAt(siege: Siege, at: number): SiegeTarget {
  const target = siege.attacks.targets[at];
  if (target === undefined) throw new RangeError(`rules: the siege has no target ${at}`);
  return target;
}

function withTargets(siege: Siege, targets: readonly SiegeTarget[]): Siege {
  return { ...siege, attacks: { ...siege.attacks, targets: [...targets] } };
}

/** The job the content plays a soldier of `siege` holding `weapon` as, an unarmed one for none;
 *  undefined for a weapon that makes no soldier of the siege's people. */
export function siegeSoldierJob(
  siege: Pick<Siege, 'tribe'>,
  weapon: string | undefined,
  people: PeopleIndex,
): string | undefined {
  return jobOfIdentity({ profession: SOLDIER_PROFESSION, weapon }, people, siege.tribe);
}

/** `row` holding the weapon that makes a soldier of `siege` the class of job `job`; the very row for a
 *  job that is no soldier's. */
function armedAs<Row extends { readonly weapon?: string | undefined }>(
  row: Row,
  siege: Siege,
  job: string,
  people: PeopleIndex,
): Row {
  const identity = people.identityOf(job, siege.tribe) ?? people.identityOf(job);
  if (identity?.profession !== SOLDIER_PROFESSION) return row;
  const { weapon: _held, ...rest } = row;
  // Only the weapon changes, so the row stays of its table.
  return (identity.weapon === undefined ? rest : { ...rest, weapon: identity.weapon }) as Row;
}

function soldierRows(siege: Siege): SiegeRows<Siege['soldierMix'][number]> {
  return {
    rows: siege.soldierMix,
    put: (soldierMix) => ({ ...siege, soldierMix: [...soldierMix] }),
    min: minEntries,
    max: list,
    add: 'addJob',
    delete: 'deleteJob',
  };
}

function launchRows(siege: Siege): SiegeRows<Siege['attacks']['launches'][number]> {
  return {
    rows: siege.attacks.launches,
    put: (launches) => ({ ...siege, attacks: { ...siege.attacks, launches: [...launches] } }),
    min: minEntries,
    max: mostLaunches,
    add: 'addLaunch',
    delete: 'deleteLaunch',
  };
}

function waveRows(siege: Siege): SiegeRows<Siege['attacks']['repeat']['waves'][number]> {
  const { repeat } = siege.attacks;
  return {
    rows: repeat.waves,
    put: (waves) => ({ ...siege, attacks: { ...siege.attacks, repeat: { ...repeat, waves: [...waves] } } }),
    min: minEntries,
    max: list,
    add: 'addWave',
    delete: 'deleteWave',
  };
}

function targetRows(siege: Siege): SiegeRows<SiegeTarget> {
  return {
    rows: siege.attacks.targets,
    put: (targets) => withTargets(siege, targets),
    min: minEntries,
    max: mostTargets,
    add: 'addTarget',
    delete: 'deleteTarget',
  };
}

type Landing = NonNullable<SiegeTarget['landings']>[number];

/** `target` with sea landings `landings`; none is the absent list. */
function withLandings(target: SiegeTarget, landings: readonly Landing[]): SiegeTarget {
  const { landings: _, ...rest } = target;
  return landings.length === 0 ? rest : { ...rest, landings: [...landings] };
}

function landingRows(siege: Siege, target: number): SiegeRows<Landing> {
  const owner = targetAt(siege, target);
  return {
    rows: owner.landings ?? [],
    put: (landings) =>
      withTargets(
        siege,
        siege.attacks.targets.map((each, at) => (at === target ? withLandings(owner, landings) : each)),
      ),
    min: 0,
    max: ships,
    add: 'addLanding',
    delete: 'deleteLanding',
  };
}

function towerRows(siege: Siege): SiegeRows<NonNullable<Siege['towerGarrison']>['posts'][number]> {
  const garrison = siege.towerGarrison;
  if (garrison === undefined) throw new Error("rules: the siege's tower garrison is off");
  return {
    rows: garrison.posts,
    put: (posts) => ({ ...siege, towerGarrison: { posts: [...posts] } }),
    min: minEntries,
    max: list,
    add: 'addTower',
    delete: 'deleteTower',
  };
}

/** The seats of the script that play no part in the siege, ascending. */
function freeSeats(script: ScriptDocument, siege: Siege): Seat[] {
  const roles = siegeRoles(siege);
  return script.seats.map((entry) => entry.seat).filter((seat) => !roles.has(seat));
}

/** Whether every attack would send at most what one attack may on foot against `targets` seats. */
function menFit(siege: Siege, targets: number): boolean {
  const { launches, repeat } = siege.attacks;
  const most = landPeopleMax(targets);
  return [...launches, ...repeat.waves].every((wave) => wave.landPeople <= most);
}

/** How many rows `table` holds, the least and the most it may, and why a new row is refused, null
 *  when one may be added. */
interface TableState {
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly addRefused: SiegeRefusal | null;
}

export function siegeTableState(script: ScriptDocument, table: SiegeTable): TableState {
  const siege = siegeOf(script);
  const { rows, min, max } = rowsOf(siege, table);
  return { count: rows.length, min, max, addRefused: addRefusal(script, siege, table) };
}

function rowsOf(siege: Siege, table: SiegeTable): SiegeRows<unknown> {
  switch (table.table) {
    case 'soldierMix':
      return soldierRows(siege);
    case 'launches':
      return launchRows(siege);
    case 'waves':
      return waveRows(siege);
    case 'targets':
      return targetRows(siege);
    case 'landings':
      return landingRows(siege, table.target);
    case 'towers':
      return towerRows(siege);
  }
}

function addRefusal(script: ScriptDocument, siege: Siege, table: SiegeTable): SiegeRefusal | null {
  const { rows, max } = rowsOf(siege, table);
  if (rows.length >= max) return 'full';
  if (table.table === 'targets') {
    if (freeSeats(script, siege).length < 2) return 'noSeats';
    if (!menFit(siege, siege.attacks.targets.length + 1)) return 'menCap';
  }
  if (table.table === 'launches' && (siege.attacks.launches.at(-1)?.atSeconds ?? 0) >= seconds)
    return 'lateLaunch';
  return null;
}

/** Whose numbers name a row in its step: the table's own, and a landing's target. */
function rowParams(table: SiegeTable, row: number) {
  return table.table === 'landings' ? { target: table.target + 1, n: row + 1 } : { n: row + 1 };
}

/**
 * A new row at the end of `table`, which repeats the last: a launch 10:00 after the last one, a
 * target on the two lowest seats that play no part, marching where the last target's men march, a
 * landing where the target's last landing lands or at its march point.
 */
export function addSiegeRow(script: ScriptDocument, table: SiegeTable): SiegeEdit {
  const siege = siegeOf(script);
  const rows = rowsOf(siege, table);
  const refused = addRefusal(script, siege, table);
  const params = rowParams(table, rows.rows.length);
  if (refused !== null) return refusedSiegeEdit(script, rows.add, refused, params);
  return siegeEdit(script, withNewRow(script, siege, table), rows.add, params);
}

function withNewRow(script: ScriptDocument, siege: Siege, table: SiegeTable): Siege {
  switch (table.table) {
    case 'soldierMix':
      return soldierRows(siege).put([...siege.soldierMix, lastOf(siege.soldierMix)]);
    case 'launches': {
      const last = lastOf(siege.attacks.launches);
      const atSeconds = Math.min(seconds, last.atSeconds + NEW_LAUNCH_GAP_SECONDS);
      return launchRows(siege).put([
        ...siege.attacks.launches,
        { landPeople: last.landPeople, ships: last.ships, atSeconds },
      ]);
    }
    case 'waves':
      return waveRows(siege).put([...siege.attacks.repeat.waves, lastOf(siege.attacks.repeat.waves)]);
    case 'targets': {
      const [seat, raider] = freeSeats(script, siege);
      const last = lastOf(siege.attacks.targets);
      if (seat === undefined || raider === undefined) throw new Error('rules: no two free seats');
      return targetRows(siege).put([...siege.attacks.targets, { seat, raider, at: last.at }]);
    }
    case 'landings': {
      const owner = targetAt(siege, table.target);
      const landings = owner.landings ?? [];
      const last = landings.at(-1) ?? { spawn: owner.at, at: owner.at };
      return landingRows(siege, table.target).put([...landings, { ...last }]);
    }
    case 'towers': {
      const rows = towerRows(siege);
      return rows.put([...rows.rows, lastOf(rows.rows)]);
    }
  }
}

/** The node a row holds once moved to `to`: the node it held where that is `to`, so a row that stays
 *  where it stood is the same row. */
const movedNode =
  ({ hx, hy }: MapNode) =>
  (held: MapNode): MapNode =>
    held.hx === hx && held.hy === hy ? held : { hx, hy };

function lastOf<Row>(rows: readonly Row[]): Row {
  const last = rows.at(-1);
  if (last === undefined) throw new Error('rules: a siege table without rows');
  return { ...last };
}

/** Row `row` of `table` taken out; a table at its least keeps it (`last`). */
export function deleteSiegeRow(script: ScriptDocument, table: SiegeTable, row: number): SiegeEdit {
  const siege = siegeOf(script);
  const rows = rowsOf(siege, table);
  const params = rowParams(table, row);
  const without = withoutRow(rows, row, table.table);
  if (without === null) return refusedSiegeEdit(script, rows.delete, 'last', params);
  return siegeEdit(script, without, rows.delete, params);
}

/** Cell `cell` set, `people` naming the weapon of a soldier's job. A launch's new time puts the launches
 *  back in order of time, and a time another launch has leaves the script as it was (`sameTime`). */
export function setSiegeCell(script: ScriptDocument, cell: SiegeCell, people: PeopleIndex): SiegeEdit {
  const siege = siegeOf(script);
  const params = rowParams(cell, cell.row);
  const replace = <Row extends object>(rows: Rows<Row, Siege>, change: (row: Row) => Row): Siege =>
    changedRow(siege, rows, cell.row, change, cell.table);
  const within = (value: number, column: SiegeNumberColumn): number => {
    assertWithin(value, siegeColumnBounds(siege, column));
    return value;
  };
  switch (cell.table) {
    case 'soldierMix': {
      if (cell.column === 'job') {
        const job = cell.value;
        return siegeEdit(
          script,
          replace(soldierRows(siege), (row) => armedAs(row, siege, job, people)),
          'job',
          params,
        );
      }
      const weight = within(cell.value, cell.column);
      return siegeEdit(
        script,
        replace(soldierRows(siege), (row) => ({ ...row, weight })),
        'weight',
        params,
      );
    }
    case 'towers': {
      if (cell.column === 'job') {
        const job = cell.value;
        return siegeEdit(
          script,
          replace(towerRows(siege), (row) => armedAs(row, siege, job, people)),
          'towerJob',
          params,
        );
      }
      const count = within(cell.value, cell.column);
      return siegeEdit(
        script,
        replace(towerRows(siege), (row) => ({ ...row, count })),
        'towerCount',
        params,
      );
    }
    case 'launches':
      return setLaunch(script, siege, cell.row, cell.column, within(cell.value, cell.column));
    case 'waves': {
      const value = within(cell.value, cell.column);
      const men = cell.column === 'landPeople';
      const change = (row: Siege['attacks']['repeat']['waves'][number]) =>
        men ? { ...row, landPeople: value } : { ...row, ships: value };
      return siegeEdit(script, replace(waveRows(siege), change), men ? 'waveMen' : 'waveShips', params);
    }
    case 'targets': {
      assertNode(cell.value, mapPoint);
      const at = movedNode(cell.value);
      return siegeEdit(
        script,
        replace(targetRows(siege), (row) => ({ ...row, at: at(row.at) })),
        'march',
        params,
      );
    }
    case 'landings': {
      assertNode(cell.value, mapPoint);
      const at = movedNode(cell.value);
      const sea = cell.column === 'sea';
      const change = (row: Landing) => (sea ? { ...row, spawn: at(row.spawn) } : { ...row, at: at(row.at) });
      const step = sea ? 'landingSea' : 'landingShore';
      return siegeEdit(script, replace(landingRows(siege, cell.target), change), step, params);
    }
  }
}

type Launch = Siege['attacks']['launches'][number];
type LaunchColumn = 'atSeconds' | 'landPeople' | 'ships';

const LAUNCH_STEPS = { atSeconds: 'launchTime', landPeople: 'launchMen', ships: 'launchShips' } as const;

const launchWith = (launch: Launch, column: Exclude<LaunchColumn, 'atSeconds'>, value: number): Launch => {
  switch (column) {
    case 'landPeople':
      return { ...launch, landPeople: value };
    case 'ships':
      return { ...launch, ships: value };
  }
};

function setLaunch(
  script: ScriptDocument,
  siege: Siege,
  row: number,
  column: LaunchColumn,
  value: number,
): SiegeEdit {
  const launches = siege.attacks.launches;
  const old = rowAt(launches, row, 'launches');
  const step = LAUNCH_STEPS[column];
  const params = { n: row + 1 };
  if (old[column] === value) return siegeEdit(script, siege, step, params);
  if (column !== 'atSeconds') {
    const changed = launches.map((launch, at) => (at === row ? launchWith(launch, column, value) : launch));
    return siegeEdit(script, launchRows(siege).put(changed), step, params);
  }
  const ordered = retimed(launches, row, value);
  if (ordered === null) return refusedSiegeEdit(script, step, 'sameTime', params);
  return siegeEdit(script, launchRows(siege).put(ordered), step, params);
}
