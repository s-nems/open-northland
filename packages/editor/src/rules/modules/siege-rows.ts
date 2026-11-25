import { MAP_SIEGE_BOUNDS } from '@open-northland/data';
import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import { removedAt } from '../script/rules.js';
import {
  refusedSiegeEdit,
  type Siege,
  type SiegeEdit,
  type SiegePoint,
  type SiegeRefusal,
  type SiegeStep,
  type SiegeTarget,
  siegeEdit,
  siegeOf,
  siegeRoles,
} from './siege.js';
import { assertPoint, assertWithin, type Bounds } from './siege-fields.js';

/** A table of the siege form: the trades of the men, the launches, the repeated waves, the targets,
 *  one target's sea landings, the trades of the tower garrison. */
export type SiegeTable =
  | { readonly table: 'jobMix' | 'launches' | 'waves' | 'targets' | 'towers' }
  | { readonly table: 'landings'; readonly target: number };

/** One cell of a table and its new value. A target's seat and raider change through `setSiegeSeat`,
 *  a launch's notice through `setSiegeNotice`. */
export type SiegeCell =
  | {
      readonly table: 'jobMix' | 'towers';
      readonly row: number;
      readonly column: 'job';
      readonly value: string;
    }
  | { readonly table: 'jobMix'; readonly row: number; readonly column: 'weight'; readonly value: number }
  | { readonly table: 'towers'; readonly row: number; readonly column: 'count'; readonly value: number }
  | {
      readonly table: 'launches';
      readonly row: number;
      readonly column: 'atSeconds' | 'landMen' | 'ships';
      readonly value: number;
    }
  | {
      readonly table: 'waves';
      readonly row: number;
      readonly column: 'landMen' | 'ships';
      readonly value: number;
    }
  | { readonly table: 'targets'; readonly row: number; readonly column: 'march'; readonly value: SiegePoint }
  | {
      readonly table: 'landings';
      readonly target: number;
      readonly row: number;
      readonly column: 'sea' | 'shore';
      readonly value: SiegePoint;
    };

/** A number column of the tables: a trade's weight, a tower post's count, a launch's time, an attack's
 *  men on foot and ships. */
export type SiegeNumberColumn = 'weight' | 'count' | 'atSeconds' | 'landMen' | 'ships';

const {
  spawnMen,
  launchMen,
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
} = MAP_SIEGE_BOUNDS;

/** The time a new launch takes after the last one: 10:00. Editor design value. */
const NEW_LAUNCH_GAP_SECONDS = 600;

/** The most men an attack may send on foot against each of `targets` seats: the spawn's own cap, and
 *  the cap of one attack shared over the targets. */
function landMenMax(targets: number): number {
  return Math.min(spawnMen, Math.floor(launchMen / Math.max(1, targets)));
}

/** The bounds of a number column of `siege`'s tables. */
export function siegeColumnBounds(siege: Siege, column: SiegeNumberColumn): Bounds {
  switch (column) {
    case 'landMen':
      return { min: 0, max: landMenMax(siege.attacks.targets.length) };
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
interface Rows<Row> {
  readonly rows: readonly Row[];
  put(rows: readonly Row[]): Siege;
  readonly min: number;
  readonly max: number;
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

function jobRows(siege: Siege): Rows<Siege['jobMix'][number]> {
  return {
    rows: siege.jobMix,
    put: (jobMix) => ({ ...siege, jobMix: [...jobMix] }),
    min: minEntries,
    max: list,
    add: 'addJob',
    delete: 'deleteJob',
  };
}

function launchRows(siege: Siege): Rows<Siege['attacks']['launches'][number]> {
  return {
    rows: siege.attacks.launches,
    put: (launches) => ({ ...siege, attacks: { ...siege.attacks, launches: [...launches] } }),
    min: minEntries,
    max: mostLaunches,
    add: 'addLaunch',
    delete: 'deleteLaunch',
  };
}

function waveRows(siege: Siege): Rows<Siege['attacks']['repeat']['waves'][number]> {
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

function targetRows(siege: Siege): Rows<SiegeTarget> {
  return {
    rows: siege.attacks.targets,
    put: (targets) => withTargets(siege, targets),
    min: minEntries,
    max: mostTargets,
    add: 'addTarget',
    delete: 'deleteTarget',
  };
}

function landingRows(siege: Siege, target: number): Rows<SiegeTarget['landings'][number]> {
  const owner = targetAt(siege, target);
  return {
    rows: owner.landings,
    put: (landings) =>
      withTargets(
        siege,
        siege.attacks.targets.map((each, at) =>
          at === target ? { ...owner, landings: [...landings] } : each,
        ),
      ),
    min: 0,
    max: ships,
    add: 'addLanding',
    delete: 'deleteLanding',
  };
}

function towerRows(siege: Siege): Rows<NonNullable<Siege['towerGarrison']>['slots'][number]> {
  const garrison = siege.towerGarrison;
  if (garrison === undefined) throw new Error("rules: the siege's tower garrison is off");
  return {
    rows: garrison.slots,
    put: (slots) => ({ ...siege, towerGarrison: { slots: [...slots] } }),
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
  const most = landMenMax(targets);
  return [...launches, ...repeat.waves].every((wave) => wave.landMen <= most);
}

/** How many rows `table` holds, the least and the most it may, and why a new row is refused, null
 *  when one may be added. */
export interface TableState {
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

function rowsOf(siege: Siege, table: SiegeTable): Rows<unknown> {
  switch (table.table) {
    case 'jobMix':
      return jobRows(siege);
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
    case 'jobMix':
      return jobRows(siege).put([...siege.jobMix, lastOf(siege.jobMix)]);
    case 'launches': {
      const last = lastOf(siege.attacks.launches);
      const atSeconds = Math.min(seconds, last.atSeconds + NEW_LAUNCH_GAP_SECONDS);
      return launchRows(siege).put([
        ...siege.attacks.launches,
        { atSeconds, landMen: last.landMen, ships: last.ships },
      ]);
    }
    case 'waves':
      return waveRows(siege).put([...siege.attacks.repeat.waves, lastOf(siege.attacks.repeat.waves)]);
    case 'targets': {
      const [seat, raider] = freeSeats(script, siege);
      const last = lastOf(siege.attacks.targets);
      if (seat === undefined || raider === undefined) throw new Error('rules: no two free seats');
      return targetRows(siege).put([
        ...siege.attacks.targets,
        { seat, raider, x: last.x, y: last.y, landings: [] },
      ]);
    }
    case 'landings': {
      const owner = targetAt(siege, table.target);
      const last = owner.landings.at(-1) ?? { spawnX: owner.x, spawnY: owner.y, x: owner.x, y: owner.y };
      return landingRows(siege, table.target).put([...owner.landings, { ...last }]);
    }
    case 'towers': {
      const rows = towerRows(siege);
      return rows.put([...rows.rows, lastOf(rows.rows)]);
    }
  }
}

function lastOf<Row>(rows: readonly Row[]): Row {
  const last = rows.at(-1);
  if (last === undefined) throw new Error('rules: a siege table without rows');
  return { ...last };
}

/** Row `row` of `table` taken out; a table at its least keeps it (`last`). */
export function deleteSiegeRow(script: ScriptDocument, table: SiegeTable, row: number): SiegeEdit {
  const siege = siegeOf(script);
  const rows = rowsOf(siege, table);
  if (row < 0 || row >= rows.rows.length) throw new RangeError(`rules: no row ${row} in ${table.table}`);
  const params = rowParams(table, row);
  if (rows.rows.length <= rows.min) return refusedSiegeEdit(script, rows.delete, 'last', params);
  return siegeEdit(script, rows.put(removedAt(rows.rows, row)), rows.delete, params);
}

/** Cell `cell` set. A launch's new time puts the launches back in order of time, and a time another
 *  launch has leaves the script as it was (`sameTime`). */
export function setSiegeCell(script: ScriptDocument, cell: SiegeCell): SiegeEdit {
  const siege = siegeOf(script);
  const params = rowParams(cell, cell.row);
  // A value the row holds already leaves the siege as it is, so no step is recorded.
  const replace = <Row extends object>(rows: Rows<Row>, change: (row: Row) => Row): Siege => {
    const old = rows.rows[cell.row];
    if (old === undefined) throw new RangeError(`rules: no row ${cell.row} in ${cell.table}`);
    const next = change(old);
    if (sameRow(old, next)) return siege;
    return rows.put(rows.rows.map((row, at) => (at === cell.row ? next : row)));
  };
  const within = (value: number, column: SiegeNumberColumn): number => {
    assertWithin(value, siegeColumnBounds(siege, column));
    return value;
  };
  switch (cell.table) {
    case 'jobMix': {
      if (cell.column === 'job') {
        const job = cell.value;
        return siegeEdit(
          script,
          replace(jobRows(siege), (row) => ({ ...row, job })),
          'job',
          params,
        );
      }
      const weight = within(cell.value, cell.column);
      return siegeEdit(
        script,
        replace(jobRows(siege), (row) => ({ ...row, weight })),
        'weight',
        params,
      );
    }
    case 'towers': {
      if (cell.column === 'job') {
        const job = cell.value;
        return siegeEdit(
          script,
          replace(towerRows(siege), (row) => ({ ...row, job })),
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
      const men = cell.column === 'landMen';
      const change = (row: Siege['attacks']['repeat']['waves'][number]) =>
        men ? { ...row, landMen: value } : { ...row, ships: value };
      return siegeEdit(script, replace(waveRows(siege), change), men ? 'waveMen' : 'waveShips', params);
    }
    case 'targets': {
      assertPoint(cell.value);
      const { x, y } = cell.value;
      return siegeEdit(
        script,
        replace(targetRows(siege), (row) => ({ ...row, x, y })),
        'march',
        params,
      );
    }
    case 'landings': {
      assertPoint(cell.value);
      const { x, y } = cell.value;
      const sea = cell.column === 'sea';
      const change = (row: SiegeTarget['landings'][number]) =>
        sea ? { ...row, spawnX: x, spawnY: y } : { ...row, x, y };
      const step = sea ? 'landingSea' : 'landingShore';
      return siegeEdit(script, replace(landingRows(siege, cell.target), change), step, params);
    }
  }
}

type Launch = Siege['attacks']['launches'][number];
type LaunchColumn = 'atSeconds' | 'landMen' | 'ships';

/** Whether two rows hold the same values, field by field. */
function sameRow(a: object, b: object): boolean {
  const entries = Object.entries(a);
  return (
    entries.length === Object.keys(b).length && entries.every(([key, value]) => Reflect.get(b, key) === value)
  );
}

const LAUNCH_STEPS = { atSeconds: 'launchTime', landMen: 'launchMen', ships: 'launchShips' } as const;

const launchWith = (launch: Launch, column: LaunchColumn, value: number): Launch => {
  switch (column) {
    case 'atSeconds':
      return { ...launch, atSeconds: value };
    case 'landMen':
      return { ...launch, landMen: value };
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
  const old = launches[row];
  if (old === undefined) throw new RangeError(`rules: no launch ${row}`);
  const step = LAUNCH_STEPS[column];
  const params = { n: row + 1 };
  if (old[column] === value) return siegeEdit(script, siege, step, params);
  if (column === 'atSeconds' && launches.some((launch, at) => at !== row && launch.atSeconds === value))
    return refusedSiegeEdit(script, step, 'sameTime', params);
  const changed = launches.map((launch, at) => (at === row ? launchWith(launch, column, value) : launch));
  const ordered = column === 'atSeconds' ? changed.sort((a, b) => a.atSeconds - b.atSeconds) : changed;
  return siegeEdit(script, launchRows(siege).put(ordered), step, params);
}
