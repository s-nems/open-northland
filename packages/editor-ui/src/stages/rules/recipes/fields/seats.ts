import type { Seat } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import type { DropdownChoice } from '@open-northland/ui/parts/dropdown';
import { selectControl } from '../../form/fields.js';
import { type Draftless, type FormControl, formField, type RecipeContext } from './form.js';

/** The seats of the map in use, by number and name. */
function seatChoices(ctx: RecipeContext): DropdownChoice<string>[] {
  return ctx.scope.script.seats
    .filter((row) => row.control !== 'none')
    .map(({ seat }) => ({ id: String(seat), label: ctx.reading.names.seatText(seat) }));
}

/** The lowest seat a person controls, else the lowest seat in use; null on a map without seats. */
export function humanSeat(scope: MapScopeModel): Seat | null {
  const seats = scope.script.seats.filter((row) => row.control !== 'none');
  return (seats.find((row) => row.control === 'human') ?? seats[0])?.seat ?? null;
}

/** The lowest seat a computer controls, else the last seat in use that is not `besides`. */
export function computerSeat(scope: MapScopeModel, besides: Seat | null): Seat | null {
  const seats = scope.script.seats.filter((row) => row.control !== 'none' && row.seat !== besides);
  return (seats.find((row) => row.control === 'computer') ?? seats.at(-1))?.seat ?? null;
}

/** The lowest seat a computer controls that has units on the map; null for none. */
export function armedComputerSeat(scope: MapScopeModel): Seat | null {
  const { seats, units } = scope.script;
  const armed = seats.find(
    (row) => row.control === 'computer' && units.some((unit) => unit.seat === row.seat),
  );
  return armed?.seat ?? null;
}

/** Whether `seat` is a seat of the map in use. */
export function seated(scope: MapScopeModel, seat: Seat | null): seat is Seat {
  return scope.script.seats.some((row) => row.seat === seat && row.control !== 'none');
}

/** `seat` while the map holds it in use; a seat that left reads as not chosen. */
export const liveSeat = (scope: MapScopeModel, seat: Seat | null): Seat | null =>
  seated(scope, seat) ? seat : null;

export function seatField(
  ctx: RecipeContext,
  key: string,
  label: string,
  read: () => Seat | null,
  put: (seat: Seat) => void,
): FormControl {
  const control = selectControl<Draftless>({
    key,
    label,
    read: () => {
      const seat = read();
      return seat === null ? '' : String(seat);
    },
    choices: () => [
      { id: '', label: ctx.words.rules.recipes.field.choose, disabled: true },
      ...seatChoices(ctx),
    ],
    write: (id) => {
      put(Number(id));
      ctx.changed();
    },
    unknown: (seat) => ctx.reading.names.seatText(Number(seat)),
  });
  return formField(label, control);
}
