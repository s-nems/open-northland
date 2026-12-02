import type { Language } from '@open-northland/data';
import { GEAR_SCHEDULE_BOUNDS, type Seat } from '@open-northland/data';
import type { ScriptDocument, TextsDocument } from '@open-northland/data/map-format';
import type { CatalogueText, IdRefusal } from '../../model/index.js';
import type { TextScriptEdit } from '../script/edit.js';
import {
  assertSlug,
  assertWithin,
  type Bounds,
  type ModuleEdit,
  type ModuleOf,
  moduleEdit,
  moduleOf,
  moduleStep,
  refusedModuleEdit,
  SECONDS_PER_MINUTE,
  switchModule,
} from './module.js';
import { type ModuleNotice, noticed, writtenNotice } from './notice.js';
import { changedRow, type Rows, retimed, rowAt, withoutRow } from './rows.js';
import { computerSeats, toggledSeat } from './seats.js';

// The gear schedule of a map's modules (the „Dostawy uzbrojenia w czasie” form of the Mechaniki tab):
// at each step's time every soldier of its seats gets the step's grants and weapon upgrades, and so does
// every soldier they make later; the game's map escalation plays it.

export type GearSchedule = ModuleOf<'gearSchedule'>;
type GearStep = GearSchedule['steps'][number];
type GearGrant = NonNullable<GearStep['grants']>[number];
type WeaponUpgrade = NonNullable<GearStep['weaponUpgrades']>[number];

/** Why an edit of the schedule left the script as it was: a list is at its longest (`full`) or keeps its
 *  last entry (`last`); a step would give nothing (`givesNothing`); a new step would fall past the
 *  longest time (`lateStep`); a step would share its time with another (`sameTime`); a weapon upgrade
 *  would give the weapon it takes (`sameWeapon`) or take a weapon another upgrade of its step takes
 *  (`weaponTwice`), which the game would never reach. */
export type GearRefusal =
  | 'full'
  | 'last'
  | 'givesNothing'
  | 'lateStep'
  | 'sameTime'
  | 'sameWeapon'
  | 'weaponTwice';

type GearEdit = ModuleEdit<GearRefusal>;

/** The undo steps of the gear form, each a key under `rules.addons.gearSchedule.steps`. */
export type GearStepName =
  | 'on'
  | 'off'
  | 'addSeat'
  | 'deleteSeat'
  | 'addStep'
  | 'deleteStep'
  | 'stepTime'
  | 'stepNotice'
  | 'addGrant'
  | 'deleteGrant'
  | 'addGood'
  | 'deleteGood'
  | 'chance'
  | 'extraChance'
  | 'addUpgrade'
  | 'deleteUpgrade'
  | 'upgradeFrom'
  | 'upgradeTo';

/** A list of the schedule: its steps, a step's grants or weapon upgrades, a grant's goods. */
export type GearTable =
  | { readonly table: 'steps' }
  | { readonly table: 'grants'; readonly step: number }
  | { readonly table: 'upgrades'; readonly step: number }
  | { readonly table: 'goods'; readonly step: number; readonly grant: number };

/** One value of a list's row and its new value. */
type GearCell =
  | { readonly table: 'steps'; readonly row: number; readonly column: 'atSeconds'; readonly value: number }
  | {
      readonly table: 'grants';
      readonly step: number;
      readonly row: number;
      readonly column: 'chancePct' | 'extraChancePct';
      readonly value: number;
    }
  | {
      readonly table: 'upgrades';
      readonly step: number;
      readonly row: number;
      readonly column: 'from' | 'to';
      readonly value: string;
    };

/** A number column of the lists. */
type GearNumberColumn = 'atSeconds' | 'chancePct' | 'extraChancePct';

const {
  seats: mostSeats,
  minEntries,
  steps: mostSteps,
  list,
  seconds,
  percent,
  minChancePct,
  slug,
} = GEAR_SCHEDULE_BOUNDS;

/** A new schedule: one step at 1:00:00 that hands out leather armour to every soldier, the content's
 *  siege map's first step in short. Editor design values. */
const NEW_STEP_SECONDS = 60 * SECONDS_PER_MINUTE;
const NEW_GRANT: GearGrant = { goods: ['armor_leather'], chancePct: percent, extraChancePct: 0 };
/** The time a new step takes after the last one: 15:00, the content's siege map's steps' beat. Editor
 *  design value. */
const NEW_STEP_GAP_SECONDS = 15 * SECONDS_PER_MINUTE;

function gearStep(step: GearStepName, params: CatalogueText['params'] = {}): CatalogueText {
  return moduleStep('gearSchedule', step, params);
}

function gearEdit(
  script: ScriptDocument,
  gear: GearSchedule,
  step: GearStepName,
  params: CatalogueText['params'] = {},
): GearEdit {
  return moduleEdit(script, 'gearSchedule', gear, gearStep(step, params));
}

function refused(
  script: ScriptDocument,
  step: GearStepName,
  why: GearRefusal,
  params: CatalogueText['params'] = {},
): GearEdit {
  return refusedModuleEdit(script, gearStep(step, params), why);
}

/** A schedule to switch on: the computer's seats get leather armour at 1:00:00. Null on a map without
 *  seats. */
export function blankGearSchedule(script: ScriptDocument): GearSchedule | null {
  const seats = computerSeats(script);
  if (seats.length === 0) return null;
  return {
    seats,
    steps: [{ atSeconds: NEW_STEP_SECONDS, grants: [cloneGrant(NEW_GRANT)] }],
  };
}

/** Switches the schedule on with `gear`, which a form kept or {@link blankGearSchedule} made, or off for
 *  null. */
export function switchGearSchedule(script: ScriptDocument, gear: GearSchedule | null): GearEdit {
  return switchModule(script, 'gearSchedule', gear);
}

/** Seat `seat`'s soldiers get the schedule's gear, or no longer; the last seat stays (`last`). */
export function setGearSeat(script: ScriptDocument, seat: Seat, on: boolean): GearEdit {
  const gear = moduleOf(script, 'gearSchedule');
  const step = on ? 'addSeat' : 'deleteSeat';
  const seats = toggledSeat(gear.seats, seat, on, { least: minEntries, most: mostSeats });
  if (typeof seats === 'string') return refused(script, step, seats, { seat });
  return gearEdit(script, seats === gear.seats ? gear : { ...gear, seats: [...seats] }, step, { seat });
}

const cloneGrant = (grant: GearGrant): GearGrant => ({ ...grant, goods: [...grant.goods] });
/** `step` giving `grants` and `weaponUpgrades`; a list that holds nothing is the absent field. */
function withGiven(
  step: GearStep,
  grants: readonly GearGrant[],
  weaponUpgrades: readonly WeaponUpgrade[],
): GearStep {
  const { grants: _, weaponUpgrades: __, ...rest } = step;
  return {
    ...rest,
    ...(grants.length === 0 ? {} : { grants: [...grants] }),
    ...(weaponUpgrades.length === 0 ? {} : { weaponUpgrades: [...weaponUpgrades] }),
  };
}
const cloneStep = ({ atSeconds, grants = [], weaponUpgrades = [] }: GearStep): GearStep =>
  withGiven(
    { atSeconds },
    grants.map(cloneGrant),
    weaponUpgrades.map((upgrade) => ({ ...upgrade })),
  );

/** Whether a step gives something, as the module asks of each one. */
const gives = (step: GearStep): boolean => step.grants !== undefined || step.weaponUpgrades !== undefined;

/** How a list is read, written back and counted, and the steps that add or take a row. */
interface GearRows<Row> extends Rows<Row, GearSchedule> {
  readonly add: GearStepName;
  readonly delete: GearStepName;
}

function withStep(gear: GearSchedule, at: number, step: GearStep): GearSchedule {
  return { ...gear, steps: gear.steps.map((each, index) => (index === at ? step : each)) };
}

function stepRows(gear: GearSchedule): GearRows<GearStep> {
  return {
    rows: gear.steps,
    put: (steps) => ({ ...gear, steps: [...steps] }),
    min: minEntries,
    max: mostSteps,
    add: 'addStep',
    delete: 'deleteStep',
  };
}

function grantRows(gear: GearSchedule, at: number): GearRows<GearGrant> {
  const step = rowAt(gear.steps, at, 'steps');
  return {
    rows: step.grants ?? [],
    put: (grants) => withStep(gear, at, withGiven(step, grants, step.weaponUpgrades ?? [])),
    min: 0,
    max: list,
    add: 'addGrant',
    delete: 'deleteGrant',
  };
}

function upgradeRows(gear: GearSchedule, at: number): GearRows<WeaponUpgrade> {
  const step = rowAt(gear.steps, at, 'steps');
  return {
    rows: step.weaponUpgrades ?? [],
    put: (weaponUpgrades) => withStep(gear, at, withGiven(step, step.grants ?? [], weaponUpgrades)),
    min: 0,
    max: list,
    add: 'addUpgrade',
    delete: 'deleteUpgrade',
  };
}

function goodRows(gear: GearSchedule, at: number, grant: number): GearRows<string> {
  const grants = grantRows(gear, at);
  const owner = rowAt(grants.rows, grant, 'grants');
  return {
    rows: owner.goods,
    put: (goods) =>
      grants.put(
        grants.rows.map((each, index) => (index === grant ? { ...owner, goods: [...goods] } : each)),
      ),
    min: minEntries,
    max: list,
    add: 'addGood',
    delete: 'deleteGood',
  };
}

function rowsOf(gear: GearSchedule, table: GearTable): GearRows<unknown> {
  switch (table.table) {
    case 'steps':
      return stepRows(gear);
    case 'grants':
      return grantRows(gear, table.step);
    case 'upgrades':
      return upgradeRows(gear, table.step);
    case 'goods':
      return goodRows(gear, table.step, table.grant);
  }
}

/** Whose numbers name a row in its step: the step's own, then the row's within it. */
function rowParams(table: GearTable, row: number) {
  switch (table.table) {
    case 'steps':
      return { n: row + 1 };
    case 'grants':
    case 'upgrades':
      return { step: table.step + 1, n: row + 1 };
    case 'goods':
      return { step: table.step + 1, n: table.grant + 1 };
  }
}

/** How many rows a list holds, the least and the most it may, and why a new row is refused, null when
 *  one may be added. */
interface GearTableState {
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly addRefused: GearRefusal | null;
}

export function gearTableState(script: ScriptDocument, table: GearTable): GearTableState {
  const gear = moduleOf(script, 'gearSchedule');
  const { rows, min, max } = rowsOf(gear, table);
  return { count: rows.length, min, max, addRefused: addRefusal(gear, table) };
}

function addRefusal(gear: GearSchedule, table: GearTable): GearRefusal | null {
  const { rows, max } = rowsOf(gear, table);
  if (rows.length >= max) return 'full';
  if (table.table === 'steps' && (gear.steps.at(-1)?.atSeconds ?? 0) >= seconds) return 'lateStep';
  return null;
}

/**
 * A new row at the end of a list, which repeats the last: a step 15:00 after the last with its grants
 * and upgrades but no notice, or a grant as the step's last one or a new one. A weapon upgrade is added
 * by {@link addWeaponUpgrade}, a good by {@link addGearGood}.
 */
export function addGearRow(
  script: ScriptDocument,
  table: { readonly table: 'steps' } | { readonly table: 'grants'; readonly step: number },
): GearEdit {
  const gear = moduleOf(script, 'gearSchedule');
  const rows = rowsOf(gear, table);
  const params = rowParams(table, rows.rows.length);
  const why = addRefusal(gear, table);
  if (why !== null) return refused(script, rows.add, why, params);
  if (table.table === 'grants') {
    const grants = grantRows(gear, table.step);
    const last = grants.rows.at(-1) ?? NEW_GRANT;
    return gearEdit(script, grants.put([...grants.rows, cloneGrant(last)]), rows.add, params);
  }
  const last = rowAt(gear.steps, gear.steps.length - 1, 'steps');
  const atSeconds = Math.min(seconds, last.atSeconds + NEW_STEP_GAP_SECONDS);
  return gearEdit(
    script,
    stepRows(gear).put([...gear.steps, { ...cloneStep(last), atSeconds }]),
    rows.add,
    params,
  );
}

/** Why `upgrade`, as row `row` of step `step`'s upgrades or a new one for null, does nothing: it gives
 *  the weapon it takes, or takes one another upgrade of the step takes. */
function upgradeRefusal(
  gear: GearSchedule,
  step: number,
  row: number | null,
  upgrade: WeaponUpgrade,
): GearRefusal | null {
  if (upgrade.from === upgrade.to) return 'sameWeapon';
  const others = (rowAt(gear.steps, step, 'steps').weaponUpgrades ?? []).filter((_, at) => at !== row);
  return others.some((other) => other.from === upgrade.from) ? 'weaponTwice' : null;
}

/** `upgrade` joins step `step`'s weapon upgrades; refused as {@link upgradeRefusal} says, or when the
 *  list is at its longest. */
export function addWeaponUpgrade(script: ScriptDocument, step: number, upgrade: WeaponUpgrade): GearEdit {
  assertSlug(upgrade.from, slug);
  assertSlug(upgrade.to, slug);
  const gear = moduleOf(script, 'gearSchedule');
  const table = { table: 'upgrades', step } as const;
  const upgrades = upgradeRows(gear, step);
  const params = rowParams(table, upgrades.rows.length);
  const why = addRefusal(gear, table) ?? upgradeRefusal(gear, step, null, upgrade);
  if (why !== null) return refused(script, 'addUpgrade', why, params);
  return gearEdit(script, upgrades.put([...upgrades.rows, { ...upgrade }]), 'addUpgrade', params);
}

/** Good `good` joins grant `grant` of step `step`; a good it lists already leaves it as it is. */
export function addGearGood(script: ScriptDocument, step: number, grant: number, good: string): GearEdit {
  assertSlug(good, slug);
  const gear = moduleOf(script, 'gearSchedule');
  const table = { table: 'goods', step, grant } as const;
  const goods = goodRows(gear, step, grant);
  const params = rowParams(table, goods.rows.length);
  if (goods.rows.includes(good)) return gearEdit(script, gear, 'addGood', params);
  if (goods.rows.length >= goods.max) return refused(script, 'addGood', 'full', params);
  return gearEdit(script, goods.put([...goods.rows, good]), 'addGood', params);
}

/** Why row `row` of a list may not go: the list keeps its least (`last`), or the step would give nothing
 *  without it (`givesNothing`); null when it may. */
export function gearDeleteRefusal(script: ScriptDocument, table: GearTable, row: number): GearRefusal | null {
  const without = withoutRow(rowsOf(moduleOf(script, 'gearSchedule'), table), row, table.table);
  if (without === null) return 'last';
  if (table.table !== 'steps' && !gives(rowAt(without.steps, table.step, 'steps'))) return 'givesNothing';
  return null;
}

/** Row `row` of a list taken out, unless {@link gearDeleteRefusal} keeps it. */
export function deleteGearRow(script: ScriptDocument, table: GearTable, row: number): GearEdit {
  const gear = moduleOf(script, 'gearSchedule');
  const rows = rowsOf(gear, table);
  const params = rowParams(table, row);
  const why = gearDeleteRefusal(script, table, row);
  const without = withoutRow(rows, row, table.table);
  if (why !== null || without === null) return refused(script, rows.delete, why ?? 'last', params);
  return gearEdit(script, without, rows.delete, params);
}

/** The bounds of a number column. */
export function gearColumnBounds(column: GearNumberColumn): Bounds {
  switch (column) {
    case 'atSeconds':
      return { min: 0, max: seconds };
    case 'chancePct':
      return { min: minChancePct, max: percent };
    case 'extraChancePct':
      return { min: 0, max: percent };
  }
}

const CELL_STEPS = {
  atSeconds: 'stepTime',
  chancePct: 'chance',
  extraChancePct: 'extraChance',
  from: 'upgradeFrom',
  to: 'upgradeTo',
} as const satisfies Record<GearCell['column'], GearStepName>;

/** Cell `cell` set. A step's new time puts the steps back in order of time, and a time another step has
 *  leaves the script as it was (`sameTime`). */
export function setGearCell(script: ScriptDocument, cell: GearCell): GearEdit {
  const gear = moduleOf(script, 'gearSchedule');
  const step = CELL_STEPS[cell.column];
  switch (cell.table) {
    case 'steps': {
      assertWithin(cell.value, gearColumnBounds(cell.column));
      const params = rowParams(cell, cell.row);
      const old = rowAt(gear.steps, cell.row, 'steps');
      if (old.atSeconds === cell.value) return gearEdit(script, gear, step, params);
      const ordered = retimed(gear.steps, cell.row, cell.value);
      if (ordered === null) return refused(script, step, 'sameTime', params);
      return gearEdit(script, stepRows(gear).put(ordered), step, params);
    }
    case 'grants': {
      assertWithin(cell.value, gearColumnBounds(cell.column));
      const { column, value } = cell;
      const change = (grant: GearGrant): GearGrant =>
        column === 'chancePct' ? { ...grant, chancePct: value } : { ...grant, extraChancePct: value };
      const next = changedRow(gear, grantRows(gear, cell.step), cell.row, change, 'grants');
      return gearEdit(script, next, step, rowParams(cell, cell.row));
    }
    case 'upgrades': {
      assertSlug(cell.value, slug);
      const { column, value } = cell;
      const params = rowParams(cell, cell.row);
      const old = rowAt(rowAt(gear.steps, cell.step, 'steps').weaponUpgrades ?? [], cell.row, 'upgrades');
      const upgrade = column === 'from' ? { ...old, from: value } : { ...old, to: value };
      if (upgrade[column] === old[column]) return gearEdit(script, gear, step, params);
      const why = upgradeRefusal(gear, cell.step, cell.row, upgrade);
      if (why !== null) return refused(script, step, why, params);
      const next = changedRow(gear, upgradeRows(gear, cell.step), cell.row, () => upgrade, 'upgrades');
      return gearEdit(script, next, step, params);
    }
  }
}

/** The notice step `step` shows when it falls due, undefined where none shows. */
export function gearNotice(gear: GearSchedule, step: number) {
  return gear.steps[step]?.notice;
}

/** Line `line` of step `step`'s notice reads `typed` in `language`, as `writtenNotice` writes a
 *  notice's line, `kept` included, committed with the script as one step. */
export function setGearNotice(
  script: ScriptDocument,
  texts: TextsDocument,
  step: number,
  line: 'title' | 'description',
  language: Language,
  typed: string,
  kept?: ModuleNotice,
): TextScriptEdit & { readonly refused: IdRefusal | null } {
  const gear = moduleOf(script, 'gearSchedule');
  const old = rowAt(gear.steps, step, 'steps');
  const written = writtenNotice(texts, old.notice, line, language, typed, kept);
  const next = written.notice === old.notice ? gear : withStep(gear, step, noticed(old, written.notice));
  return {
    ...gearEdit(script, next, 'stepNotice', { n: step + 1 }),
    baseStrings: texts,
    records: written.records,
    refused: written.refused,
  };
}
