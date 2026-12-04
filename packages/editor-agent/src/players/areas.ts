import type { Seat } from '@open-northland/data';
import { type HeadquartersTest, planOf, stanceOf } from '@open-northland/editor/players';
import type { AiTask, ComputerSeat, ScriptDocument } from '@open-northland/map-format';
import { personWho } from '../reads/thing-rows.js';
import { placeCovers } from '../terrain/index.js';

/** How many seats an area's contents name, and how many jobs of one seat; the rest are counted. Agent
 *  design values. */
export const MAX_AREA_SEATS = 3;
export const MAX_AREA_JOBS = 3;

const ENEMY = 'enemy';

type Unit = ScriptDocument['units'][number];

/** `8 soldier sword_long, 4 carrier and 2 more`: a seat's people by who they are, the most numerous
 *  first. */
function jobsText(people: readonly Unit[]): string {
  const counts = new Map<string, number>();
  for (const unit of people) {
    const job = unit.kind === 'person' ? personWho(unit) : unit.kind;
    counts.set(job, (counts.get(job) ?? 0) + 1);
  }
  const sorted = [...counts].sort((a, b) => b[1] - a[1]);
  const named = sorted.slice(0, MAX_AREA_JOBS).map(([job, count]) => `${count} ${job}`);
  const rest = sorted.slice(MAX_AREA_JOBS).reduce((sum, [, count]) => sum + count, 0);
  return `${named.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}

/** `seat 1: headquarters u47, 6 other buildings, 12 people (8 soldier sword_long, 4 carrier)`. */
function seatHolds(seat: Seat | 'wild', units: readonly Unit[], isHeadquarters: HeadquartersTest): string {
  const buildings = units.filter((unit) => unit.kind === 'building');
  const seats = buildings.filter((unit) => unit.kind === 'building' && isHeadquarters(unit));
  const people = units.filter(
    (unit) => unit.kind === 'person' || unit.kind === 'monster' || unit.kind === 'animal',
  );
  const vehicles = units.filter((unit) => unit.kind === 'vehicle').length;
  const others = buildings.length - seats.length;
  const parts = [
    ...(seats.length === 0 ? [] : [`headquarters ${seats.map((unit) => unit.id).join(', ')}`]),
    ...(others === 0
      ? []
      : [`${others} ${seats.length === 0 ? '' : 'other '}building${others === 1 ? '' : 's'}`]),
    ...(people.length === 0 ? [] : [`${people.length} living (${jobsText(people)})`]),
    ...(vehicles === 0 ? [] : [`${vehicles} vehicle${vehicles === 1 ? '' : 's'}`]),
  ];
  return `${seat === 'wild' ? 'wild' : `seat ${seat}`}: ${parts.join(', ')}`;
}

/** `area a3 holds at the start seat 1: headquarters u47, 12 living (...); seat 2: ...`, or that it holds
 *  nothing; null for a task without a filled area. */
export function areaHoldsText(
  script: ScriptDocument,
  area: string | null,
  isHeadquarters: HeadquartersTest,
): string | null {
  const place = area === null ? undefined : script.places.find((each) => each.id === area);
  if (place === undefined) return null;
  const inside = script.units.filter((unit) => placeCovers(place, unit.hx, unit.hy));
  if (inside.length === 0) return 'its area holds no unit at the start';
  const bySeat = new Map<Seat | 'wild', Unit[]>();
  for (const unit of inside) bySeat.set(unit.seat, [...(bySeat.get(unit.seat) ?? []), unit]);
  const seats = [...bySeat].sort((a, b) => b[1].length - a[1].length);
  const named = seats.slice(0, MAX_AREA_SEATS).map(([seat, units]) => seatHolds(seat, units, isHeadquarters));
  const rest = seats.length - named.length;
  return `its area holds at the start ${named.join('; ')}${rest > 0 ? `; and units of ${rest} more seats` : ''}`;
}

/** What makes `from` hold `to` as enemy during the match: rules' setStance lines and its plan's
 *  setStance tasks, each named. */
function enemyMakers(script: ScriptDocument, from: Seat, to: Seat): string[] {
  const rules = script.folders.flatMap((folder) =>
    folder.rules
      .filter((rule) =>
        rule.actions.some(
          (line) =>
            line.kind === 'setStance' &&
            Reflect.get(line, 'from') === from &&
            Reflect.get(line, 'to') === to &&
            Reflect.get(line, 'stance') === ENEMY,
        ),
      )
      .map((rule) => rule.id),
  );
  const tasks = (planOf(script, from)?.tasks ?? []).flatMap((task: AiTask, at) =>
    task.kind === 'setStance' && task.to === to && task.stance === ENEMY ? [`tasks[${at}]`] : [],
  );
  return [
    ...(rules.length === 0
      ? []
      : [`${rules.length === 1 ? 'rule' : 'rules'} ${rules.join(', ')} (setStance)`]),
    ...(tasks.length === 0 ? [] : [`its plan's ${tasks.join(', ')}`]),
  ];
}

/** Whether `makers` reads as one thing: one rule and no task, or one task and no rule. */
const oneMaker = (makers: readonly string[]): boolean => makers.length === 1 && !/,/.test(makers[0] ?? '');

/** For an attack on an area, each seat with units in it that the plan's seat does not hold as enemy at
 *  the start, and what makes it one later, if anything does. */
export function attackStanceText(
  script: ScriptDocument,
  plan: ComputerSeat,
  task: Extract<AiTask, { readonly kind: 'attack' }>,
): string | null {
  const place = task.area === null ? undefined : script.places.find((each) => each.id === task.area);
  if (place === undefined) return null;
  const owners = new Set<Seat>();
  for (const unit of script.units)
    if (unit.seat !== 'wild' && unit.seat !== plan.seat && placeCovers(place, unit.hx, unit.hy))
      owners.add(unit.seat);
  const peaceful = [...owners].filter((owner) => stanceOf(script, plan.seat, owner) !== ENEMY);
  if (peaceful.length === 0) return null;
  return peaceful
    .map((owner) => {
      const stance = stanceOf(script, plan.seat, owner);
      const makers = enemyMakers(script, plan.seat, owner);
      const struck =
        stanceOf(script, owner, plan.seat) === ENEMY
          ? ` Seat ${owner} holds it as enemy, so the first blow seat ${owner} strikes makes it enemy.`
          : '';
      const later =
        makers.length === 0
          ? `nothing written makes it enemy, so its band fights nobody there.${struck}`
          : `${makers.join(' and ')} make${oneMaker(makers) ? 's' : ''} it enemy; until then its band fights nobody there.`;
      return `seat ${plan.seat} holds seat ${owner} ${stance} at the start: ${later}`;
    })
    .join(' ');
}

/** What a plan's attack or defence aims at, as read_players prints it after the row's sentence: what
 *  its area holds at the start and, for an attack, the seats there it does not fight yet; null for
 *  another task or one without a filled area. Takes any script, a drafted one included. */
export function taskTargetText(
  script: ScriptDocument,
  plan: ComputerSeat,
  task: AiTask,
  isHeadquarters: HeadquartersTest,
): string | null {
  if (task.kind !== 'attack' && task.kind !== 'defend') return null;
  const holds = areaHoldsText(script, task.area, isHeadquarters);
  const stance = task.kind === 'attack' ? attackStanceText(script, plan, task) : null;
  const parts = [holds, stance].filter((part) => part !== null);
  return parts.length === 0 ? null : parts.join('; ');
}
