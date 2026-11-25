import { HALF_CELLS_PER_CELL, type MapCells, siegeAttack } from '@open-northland/data';
import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import type { CatalogueText } from '../../model/index.js';
import type { ScriptEdit } from '../script/edit.js';
import { ruleEdit } from '../script/rules.js';

// The siege of a map's modules (the „Oblężenie” form of the Dodatki tab, RULES.md section 7). Every
// field means what the module schema states (`@open-northland/data` `map-modules/schema.ts`); the
// game's map escalation plays it. Each edit keeps the module valid for the format.

export type Siege = NonNullable<ScriptDocument['modules']['siege']>;
export type SiegeTarget = Siege['attacks']['targets'][number];

/** A node of the half-cell lattice, as the siege names its points. */
export interface SiegePoint {
  readonly x: number;
  readonly y: number;
}

/** Why an edit of the siege left the script as it was: the table is at its longest (`full`) or keeps
 *  its last row (`last`); a new target finds no two seats without a part (`noSeats`), or would make an
 *  attack send more men on foot than one attack may (`menCap`); a new launch would fall past the
 *  longest time (`lateLaunch`) or a launch would share its time with another (`sameTime`); a seat
 *  swap would break the seats' rules of an imported siege (`roles`). */
export type SiegeRefusal = 'full' | 'last' | 'noSeats' | 'menCap' | 'lateLaunch' | 'sameTime' | 'roles';

/** An edit of the siege, or why the script stayed as it was. */
export type SiegeEdit = ScriptEdit & { readonly refused: SiegeRefusal | null };

/** The undo steps of the siege form, each a key under `rules.addons.siege.steps` of the editor
 *  catalogue. */
export type SiegeStep =
  | 'on'
  | 'off'
  | SiegeField
  | 'strongholdSeat'
  | 'targetSeat'
  | 'raiderSeat'
  | `${SiegePart}On`
  | `${SiegePart}Off`
  | 'addJob'
  | 'deleteJob'
  | 'job'
  | 'weight'
  | 'addLaunch'
  | 'deleteLaunch'
  | 'launchTime'
  | 'launchMen'
  | 'launchShips'
  | 'addWave'
  | 'deleteWave'
  | 'waveMen'
  | 'waveShips'
  | 'addTarget'
  | 'deleteTarget'
  | 'march'
  | 'addLanding'
  | 'deleteLanding'
  | 'landingSea'
  | 'landingShore'
  | 'addTower'
  | 'deleteTower'
  | 'towerJob'
  | 'towerCount'
  | 'attackNotice'
  | 'launchNotice'
  | 'landingNotice';

/** A field of the siege the form sets by name (`siege-fields.ts`). */
export type SiegeField =
  | 'keepBuilding'
  | 'keepPoint'
  | 'keepRange'
  | 'tribe'
  | 'repeatEvery'
  | 'endDeadPct'
  | 'endAfter'
  | 'guardBase'
  | 'guardStep'
  | 'guardStepTime'
  | 'guardMax'
  | 'refillEvery'
  | 'refillBase'
  | 'refillStep'
  | 'refillStepTime'
  | 'refillMax'
  | 'shipType'
  | 'menPerShip'
  | 'revealRange'
  | 'catapultTime'
  | 'builders'
  | 'porterCount'
  | 'cartType'
  | 'porterPoint'
  | 'porterRadius';

/** An optional part of the siege, each switched on and off as a whole. */
export type SiegePart = 'landings' | 'catapults' | 'builders' | 'porters' | 'towerGarrison';

export function siegeStep(step: SiegeStep, params: CatalogueText['params'] = {}): CatalogueText {
  return { key: `rules.addons.siege.steps.${step}`, params };
}

/** The script with `siege` as its siege module, or without one for null. */
export function withSiege(script: ScriptDocument, siege: Siege | null): ScriptDocument {
  const { siege: _, ...others } = script.modules;
  return { ...script, modules: siege === null ? others : { ...others, siege } };
}

/** An edit of the siege to `siege`, named `step`, or `script` itself when nothing changed. */
export function siegeEdit(
  script: ScriptDocument,
  siege: Siege,
  step: SiegeStep,
  params: CatalogueText['params'] = {},
): SiegeEdit {
  const next = siege === script.modules.siege ? script : withSiege(script, siege);
  return { ...ruleEdit(script, next, siegeStep(step, params)), refused: null };
}

/** The script left as it was, and why. */
export function refusedSiegeEdit(
  script: ScriptDocument,
  step: SiegeStep,
  refused: SiegeRefusal,
  params: CatalogueText['params'] = {},
): SiegeEdit {
  return { ...ruleEdit(script, script, siegeStep(step, params)), refused };
}

/** The siege of `script`; throws for a script without one, which no siege edit is made on. */
export function siegeOf(script: ScriptDocument): Siege {
  const siege = script.modules.siege;
  if (siege === undefined) throw new Error('rules: the script has no siege');
  return siege;
}

/** Switches the siege on with `siege`, which a form kept or `blankSiege` made, or off for null. The map
 *  stores a module only while it is on (FORMAT.md "Modules"). */
export function switchSiege(script: ScriptDocument, siege: Siege | null): SiegeEdit {
  const step = siegeStep(siege === null ? 'off' : 'on');
  const on = script.modules.siege !== undefined;
  const next = on === (siege !== null) ? script : withSiege(script, siege);
  return { ...ruleEdit(script, next, step), refused: null };
}

const MINUTE = 60;

/** The seats a siege takes at least: its stronghold, a targeted seat and that seat's raider, three
 *  seats apart as the module's seat rules ask. */
export const SIEGE_SEATS = 3;

/** The node in the middle of a map of `cells`. */
export function middleNode(cells: MapCells): SiegePoint {
  return { x: (cells.width * HALF_CELLS_PER_CELL) / 2, y: (cells.height * HALF_CELLS_PER_CELL) / 2 };
}

/** The keep a new siege names: a barracks, the keep of the content's siege map. Editor design value. */
const NEW_KEEP = 'barracks';
/** The range around the stronghold point a new siege's keep counts in, in hexes, as the content's siege
 *  map has it. Editor design value. */
const NEW_KEEP_RANGE = 10;
/** A new siege's trades: swordsmen and archers in equal shares. Editor design value. */
const NEW_JOB_MIX = [
  { job: 'soldier_sword_short', weight: 1 },
  { job: 'soldier_bow_short', weight: 1 },
] as const;
/** A new siege's schedule: a first attack of 10 men at 30:00, then one of 20 every 20:00, each ended
 *  once 80 % of its men fell or 10:00 after it set out, as the content's siege map opens. Editor
 *  design values. */
const NEW_LAUNCH = { atSeconds: 30 * MINUTE, landMen: 10, ships: 0 } as const;
const NEW_REPEAT = { everySeconds: 20 * MINUTE, waves: [{ landMen: 20, ships: 0 }] } as const;
const NEW_END_DEAD_PCT = 80;
const NEW_END_AFTER_SECONDS = 10 * MINUTE;
/** A new siege's guard: 20 soldiers, 5 more per targeted seat every 30:00 up to 30, refilled every
 *  40 s with 2 men and one more for every 15:00 up to 16, the content's siege map's beat for a smaller
 *  stronghold. Editor design values. */
const NEW_GUARD = {
  base: 20,
  perSeatStep: 5,
  stepSeconds: 30 * MINUTE,
  perSeatMax: 30,
  refill: { everySeconds: 40, baseMen: 2, stepMen: 1, stepSeconds: 15 * MINUTE, maxMen: 16 },
} as const;

/**
 * A siege for `script` on a map of `cells`, to switch on: the highest seat holds the stronghold, the
 * next one below raids the lowest seat, the stronghold seat's tribe makes the men, and every point
 * stands in the middle of the map. Null when the script has fewer than {@link SIEGE_SEATS} seats.
 */
export function blankSiege(script: ScriptDocument, cells: MapCells): Siege | null {
  const seats = script.seats;
  const target = seats[0];
  const raider = seats.at(-2);
  const stronghold = seats.at(-1);
  if (seats.length < SIEGE_SEATS || target === undefined || raider === undefined || stronghold === undefined)
    return null;
  const middle = middleNode(cells);
  return {
    stronghold: { seat: stronghold.seat, building: NEW_KEEP, ...middle, range: NEW_KEEP_RANGE },
    tribe: stronghold.tribe,
    jobMix: NEW_JOB_MIX.map((share) => ({ ...share })),
    attacks: {
      launches: [{ ...NEW_LAUNCH }],
      repeat: { everySeconds: NEW_REPEAT.everySeconds, waves: NEW_REPEAT.waves.map((wave) => ({ ...wave })) },
      endDeadPct: NEW_END_DEAD_PCT,
      endAfterSeconds: NEW_END_AFTER_SECONDS,
      targets: [{ seat: target.seat, raider: raider.seat, ...middle, landings: [] }],
    },
    guard: { ...NEW_GUARD, refill: { ...NEW_GUARD.refill } },
  };
}

/** A seat's part in the siege: the stronghold, or a target's seat or raider, by the target's index. */
export type SiegeRole =
  | { readonly role: 'stronghold' }
  | { readonly role: 'target' | 'raider'; readonly target: number };

/** The part of each seat that plays one: the stronghold first, then each target's seat and raider. A
 *  seat with two parts, which an imported siege may hold, is listed by its first. */
export function siegeRoles(siege: Siege): ReadonlyMap<Seat, SiegeRole> {
  const roles = new Map<Seat, SiegeRole>([[siege.stronghold.seat, { role: 'stronghold' }]]);
  siege.attacks.targets.forEach((target, at) => {
    if (!roles.has(target.seat)) roles.set(target.seat, { role: 'target', target: at });
    if (!roles.has(target.raider)) roles.set(target.raider, { role: 'raider', target: at });
  });
  return roles;
}

/** The seat that plays `role`. */
export function seatOf(siege: Siege, role: SiegeRole): Seat {
  if (role.role === 'stronghold') return siege.stronghold.seat;
  const target = siege.attacks.targets[role.target];
  if (target === undefined) throw new RangeError(`rules: the siege has no target ${role.target}`);
  return role.role === 'target' ? target.seat : target.raider;
}

/** The siege with `seat` playing `role`. */
function withSeat(siege: Siege, role: SiegeRole, seat: Seat): Siege {
  if (role.role === 'stronghold') return { ...siege, stronghold: { ...siege.stronghold, seat } };
  const targets = siege.attacks.targets.map((target, at) => {
    if (at !== role.target) return target;
    return role.role === 'target' ? { ...target, seat } : { ...target, raider: seat };
  });
  return { ...siege, attacks: { ...siege.attacks, targets } };
}

/** Whether the siege's seats keep the module's rules: no seat targeted twice, no raider attacking twice,
 *  and no raider that is the stronghold or a target. */
export function seatsHoldRules(siege: Siege): boolean {
  const targets = siege.attacks.targets.map((target) => target.seat);
  const raiders = siege.attacks.targets.map((target) => target.raider);
  if (new Set(targets).size !== targets.length || new Set(raiders).size !== raiders.length) return false;
  return raiders.every((raider) => raider !== siege.stronghold.seat && !targets.includes(raider));
}

const SEAT_STEPS: Readonly<Record<SiegeRole['role'], SiegeStep>> = {
  stronghold: 'strongholdSeat',
  target: 'targetSeat',
  raider: 'raiderSeat',
};

/**
 * Seat `seat` of the script plays `role`. A seat that plays another part takes the part's old seat in
 * exchange, so the parts stay on separate seats; a swap the seats' rules refuse leaves the script as it
 * was (`roles`).
 */
export function setSiegeSeat(script: ScriptDocument, role: SiegeRole, seat: Seat): SiegeEdit {
  if (!script.seats.some((entry) => entry.seat === seat))
    throw new RangeError(`rules: the map has no seat ${seat}`);
  const siege = siegeOf(script);
  const step = SEAT_STEPS[role.role];
  const params = role.role === 'stronghold' ? {} : { n: role.target + 1 };
  const old = seatOf(siege, role);
  if (old === seat) return siegeEdit(script, siege, step, params);
  const other = siegeRoles(siege).get(seat);
  const placed = withSeat(siege, role, seat);
  const next = other === undefined ? placed : withSeat(placed, other, old);
  if (!seatsHoldRules(next)) return refusedSiegeEdit(script, step, 'roles', params);
  return siegeEdit(script, next, step, params);
}

/** One attack on the timeline: a launch of the table, or one of the repeats after the last. */
export interface SiegeMark {
  readonly atSeconds: number;
  readonly landMen: number;
  readonly ships: number;
  readonly repeat: boolean;
}

/** The attacks of the schedule up to `untilSeconds` of the match, in order. */
export function siegeTimeline(siege: Siege, untilSeconds: number): SiegeMark[] {
  const { attacks } = siege;
  const marks: SiegeMark[] = [];
  for (let index = 0; ; index++) {
    const { atSeconds, landMen, ships } = siegeAttack(attacks, index);
    if (atSeconds > untilSeconds) return marks;
    marks.push({ atSeconds, landMen, ships, repeat: index >= attacks.launches.length });
  }
}
