import type { Seat } from '@open-northland/data';
import { emptyPlanFields, planOf, stanceOf } from '@open-northland/editor/players';
import { type ComputerSeat, NO_CONTINENT, type Place, type ScriptDocument } from '@open-northland/map-format';
import { stanceId } from '../../../players/index.js';
import { ownNodes, placeCovers, seatStart } from '../../../terrain/index.js';
import type { Batch } from '../../batch.js';

const ENEMY = 'enemy';

/** Rows of `plan` that `stored` lacks, by their JSON, with their index. */
function writtenRows<Row>(rows: readonly Row[], stored: readonly Row[] | undefined) {
  const kept = new Set((stored ?? []).map((row) => JSON.stringify(row)));
  return rows.flatMap((row, index) => (kept.has(JSON.stringify(row)) ? [] : [{ row, index }]));
}

/** The op that makes seat `from` hold seat `to` as enemy. */
export const enemyStanceOp = (from: Seat, to: Seat): string =>
  JSON.stringify({ op: 'patch', type: 'stance', id: stanceId(from, to), value: { stance: ENEMY } });

/** Whether anything in the scope can make `seat` hold another seat as enemy during the match: a
 *  stance of the start, a setStance task of its plan, a rule's setStance action. */
export function canTurnHostile(script: ScriptDocument, seat: Seat): boolean {
  if (script.relations.some((row) => row.from === seat && row.stance === ENEMY)) return true;
  const tasks = planOf(script, seat)?.tasks ?? [];
  if (tasks.some((task) => task.kind === 'setStance' && task.stance === ENEMY)) return true;
  return script.folders.some((folder) =>
    folder.rules.some((rule) =>
      rule.actions.some((line) => line.kind === 'setStance' && Reflect.get(line, 'stance') === ENEMY),
    ),
  );
}

/** The seats other than `seat` whose buildings stand in `place`. */
function buildingOwners(script: ScriptDocument, place: Place, seat: Seat): Set<Seat> {
  const owners = new Set<Seat>();
  for (const unit of script.units)
    if (unit.kind === 'building' && unit.seat !== seat && placeCovers(place, unit.hx, unit.hy))
      owners.add(unit.seat);
  return owners;
}

/** The fields of a row that name a place, with the places they name. */
function placesOf(row: object, script: ScriptDocument): { readonly field: string; readonly place: Place }[] {
  return ['area', 'rally', 'point', 'route'].flatMap((field) => {
    const id: unknown = Reflect.get(row, field);
    const place = typeof id === 'string' ? script.places.find((each) => each.id === id) : undefined;
    return place === undefined ? [] : [{ field, place }];
  });
}

/** The warnings a plan the batch wrote earns, about the rows it wrote: a defence that takes nobody,
 *  an attack on buildings of seats the planner never fights, a place on another continent than the
 *  seat's start, fields left unfilled. */
export function planNotes(
  script: ScriptDocument,
  plan: ComputerSeat,
  stored: ComputerSeat | undefined,
  batch: Batch,
): string[] {
  const notes: string[] = [];
  const { seat } = plan;
  if (stored === undefined && planOf(script, seat) !== undefined)
    notes.push(
      `Seat ${seat} had no plan, so the computer played it alone; with this plan it reads as Map AI, as after the editor's first plan edit.`,
    );
  if (plan.disabled === true)
    notes.push(`Seat ${seat}'s plan is disabled: neither it nor the computer player runs.`);
  const tasks = writtenRows(plan.tasks, stored?.tasks);
  for (const { row, index } of tasks) {
    if (row.kind === 'defend' && row.soldiers.min > 0 && row.soldiers.max === undefined)
      notes.push(
        `tasks[${index}] defends with min ${row.soldiers.min} and no max: a defence without a cap takes men only when its min is 0, so it takes nobody. Give it a max.`,
      );
  }
  const hostile = canTurnHostile(script, seat);
  for (const { row, index } of tasks) {
    if (row.kind !== 'attack' || row.area === null || hostile) continue;
    const place = script.places.find((each) => each.id === row.area);
    const owners = place === undefined ? new Set<Seat>() : buildingOwners(script, place, seat);
    if (owners.size === 0 || [...owners].some((owner) => stanceOf(script, seat, owner) === ENEMY)) continue;
    notes.push(
      `tasks[${index}] attacks ${row.area}, where seats ${[...owners].join(', ')} have buildings, but seat ${seat} holds no seat as enemy and no stance, plan task or rule makes one: its band attacks only buildings of a seat it holds as enemy, so it walks there and attacks none. Make one an enemy with ${enemyStanceOp(seat, [...owners][0] ?? seat)} or a setStance task, if it should fight.`,
    );
  }
  const { lattice } = batch;
  const start = seatStart(script.units, seat, batch.ports.content.checks.isHeadquarters);
  const continent = (hx: number, hy: number): number =>
    lattice?.onMap(hx, hy) === true ? lattice.continent(hx, hy) : NO_CONTINENT;
  const home = start === null ? NO_CONTINENT : continent(start.unit.hx, start.unit.hy);
  if (home !== NO_CONTINENT) {
    const rows = [
      ...writtenRows(plan.conditions, stored?.conditions).map(({ row, index }) => ({
        row,
        at: `conditions[${index}]`,
      })),
      ...tasks.map(({ row, index }) => ({ row, at: `tasks[${index}]` })),
    ];
    for (const { row, at } of rows)
      for (const { field, place } of placesOf(row, script)) {
        const away = ownNodes(place).flatMap(({ hx, hy }, index) => {
          const there = continent(hx, hy);
          return there !== NO_CONTINENT && there !== home ? [index] : [];
        });
        if (away.length === 0) continue;
        const what =
          place.kind !== 'route'
            ? `${place.id} lies`
            : `${place.id} ${away.length === 1 ? 'node' : 'nodes'} ${away.join(', ')} ${away.length === 1 ? 'lies' : 'lie'}`;
        notes.push(
          `${at} ${field} ${what} on another continent than seat ${seat}'s start, and no walkable ground joins the two.`,
        );
      }
  }
  const empty = emptyPlanFields(plan).map((path) => path.join('.'));
  if (empty.length > 0)
    notes.push(
      `Seat ${seat}'s plan leaves unfilled: ${empty.join(', ')}; the game refuses the map until each is filled.`,
    );
  return notes;
}
