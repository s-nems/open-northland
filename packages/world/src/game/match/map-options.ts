import type { LoweredMapScript } from '@open-northland/data';
import { type MapOptionChoices, parseMapOptionChoices } from '@open-northland/lockstep';

/** `?options=ct1:2,sc3:0`: the value each option's counter starts at. */
const OPTIONS_PARAM = 'options';

/** The choices the search names; none for a search without them or with ones no map could hold. */
export function mapOptionsParam(params: URLSearchParams): MapOptionChoices | undefined {
  const raw = params.get(OPTIONS_PARAM);
  if (raw === null || raw === '') return undefined;
  const pairs = raw.split(',').map((pair) => {
    const [counter = '', value = ''] = pair.split(':');
    return [counter, value === '' ? Number.NaN : Number(value)] as const;
  });
  try {
    return parseMapOptionChoices(Object.fromEntries(pairs), OPTIONS_PARAM);
  } catch {
    // A mistyped address plays the map as its author set it.
    return undefined;
  }
}

/** Writes `choices` as {@link mapOptionsParam} reads them; none writes nothing. */
export function writeMapOptionsParam(params: URLSearchParams, choices: MapOptionChoices = {}): void {
  const pairs = Object.entries(choices).map(([counter, value]) => `${counter}:${value}`);
  if (pairs.length > 0) params.set(OPTIONS_PARAM, pairs.join(','));
}

/** What the first counters of `script` start at with `choices`, by index; undefined where no choice the
 *  map offers differs from its own start values. */
export function optionCounterStarts(
  script: LoweredMapScript | null,
  choices: MapOptionChoices | undefined,
): readonly number[] | undefined {
  if (script?.options === undefined || script.counters === undefined || choices === undefined)
    return undefined;
  const starts = [...script.counters];
  for (const { counter, index, values } of script.options) {
    const chosen = choices[counter];
    if (chosen !== undefined && values.includes(chosen)) starts[index] = chosen;
  }
  return starts.every((start, index) => start === script.counters?.[index]) ? undefined : starts;
}

/** What a menu knows of an option: its counter, the author's own value and the values offered. */
export interface OfferedOption {
  readonly counter: string;
  readonly initial: number;
  readonly choices: readonly { readonly value: number }[];
}

/** The options of a lowered script as a menu reads them, its opening value the one the map index gives. */
export function scriptOptions(script: LoweredMapScript | null): readonly OfferedOption[] {
  return (script?.options ?? []).flatMap(({ counter, index, values }) => {
    const start = script?.counters?.[index];
    const initial = start !== undefined && values.includes(start) ? start : values[0];
    return initial === undefined ? [] : [{ counter, initial, choices: values.map((value) => ({ value })) }];
  });
}

/** The choices a room opens with, written into its settings so the game starts at what the room shows. */
export function roomMapOptions(
  script: LoweredMapScript | null,
  params: URLSearchParams,
): { readonly options?: MapOptionChoices } {
  const options = initialMapOptions(scriptOptions(script), mapOptionsParam(params));
  return options === undefined ? {} : { options };
}

/** The choices a menu opens with: `kept` where the map offers it, else the author's own. */
export function initialMapOptions(
  options: readonly OfferedOption[],
  kept: MapOptionChoices = {},
): MapOptionChoices | undefined {
  if (options.length === 0) return undefined;
  return Object.fromEntries(
    options.map(({ counter, initial, choices }) => {
      const chosen = kept[counter];
      const offered = chosen !== undefined && choices.some(({ value }) => value === chosen);
      return [counter, offered ? chosen : initial];
    }),
  );
}
