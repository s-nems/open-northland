import type { ReadMap } from '../validate/read.js';
import { MAP_FORMAT_VERSION } from '../version.js';

/** One migration step: a map's documents of the released format `from`, still as JSON, rewritten in
 *  format `from + 1`, headers included. Pure: it reads the documents and nothing else. */
export interface FormatStep {
  readonly from: number;
  readonly lift: (map: ReadMap) => ReadMap;
}

/** The step from each released format before the current one, oldest first. Empty while no release
 *  has frozen a format. */
export const FORMAT_STEPS: readonly FormatStep[] = [];

/** The format every document of `map` is written in, null when they differ. */
function formatOf(map: ReadMap): number | null {
  const formats = new Set<number>();
  for (const scope of [map.main, ...map.subMaps.values()])
    for (const document of Object.values(scope)) formats.add(document.header.format);
  const [format, other] = formats;
  return format !== undefined && other === undefined ? format : null;
}

/** The steps that lift `format` to the current one, in order; null when one on the way is missing. */
function stepsFrom(format: number): FormatStep[] | null {
  const steps: FormatStep[] = [];
  for (let from = format; from < MAP_FORMAT_VERSION; from++) {
    const step = FORMAT_STEPS.find((item) => item.from === from);
    if (step === undefined) return null;
    steps.push(step);
  }
  return steps;
}

/** Whether this build reads documents of `format`: the current one, or an older one the steps lift. */
export function readsMapFormat(format: number): boolean {
  return format <= MAP_FORMAT_VERSION && stepsFrom(format) !== null;
}

/** `map` in the current format, an older one lifted step by step. A map whose documents differ in
 *  format, or whose format no chain of steps lifts, is left as read: the shape stage refuses it. */
export function migratedMap(map: ReadMap): ReadMap {
  const format = formatOf(map);
  const steps = format === null ? null : stepsFrom(format);
  return steps === null ? map : steps.reduce((lifted, step) => step.lift(lifted), map);
}
