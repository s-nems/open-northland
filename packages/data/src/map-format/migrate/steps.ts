import { documentFormat, MAP_FORMAT_VERSION } from '../version.js';

/** The documents of the main map or of one sub-map as JSON, by document name. The names are the
 *  format's own at the version the documents are in, so a step may add, drop or rename one. */
export type StepScope = Readonly<Record<string, unknown>>;

/** A map's documents as a step reads and writes them. A room copy holds no sub-map. */
export interface StepMap {
  readonly main: StepScope;
  readonly subMaps: ReadonlyMap<string, StepScope>;
}

/** One migration step: a map's documents of the released format `from` rewritten in format
 *  `from + 1`, headers included. `packages/data/AGENTS.md` holds what a step must keep to. */
export interface FormatStep {
  readonly from: number;
  readonly lift: (map: StepMap) => StepMap;
}

/** The step from each released format before the current one, oldest first. Empty while no release
 *  has frozen a format. */
export const FORMAT_STEPS: readonly FormatStep[] = [];

/** What reading a map's documents for their format gives. */
export type LiftedMap =
  /** Every document is in the current format, or none says its format. */
  | { readonly kind: 'current' }
  | { readonly kind: 'lifted'; readonly from: number; readonly map: StepMap }
  | { readonly kind: 'newer'; readonly format: number }
  /** The documents differ in format: `formats` ascending. */
  | { readonly kind: 'mixed'; readonly formats: readonly number[] }
  /** No chain of steps starts at `format`, or a step threw or gave no map. */
  | { readonly kind: 'unliftable'; readonly format: number };

/** The steps that lift `format` to the current one, in order; null when one on the way is missing. */
function stepsFrom(format: number, steps: readonly FormatStep[]): FormatStep[] | null {
  const chain: FormatStep[] = [];
  for (let from = format; from < MAP_FORMAT_VERSION; from++) {
    const step = steps.find((item) => item.from === from);
    if (step === undefined) return null;
    chain.push(step);
  }
  return chain;
}

/** Whether this build reads documents of `format`: the current one, or an older one `steps` lift. */
export function readsMapFormat(format: number, steps: readonly FormatStep[] = FORMAT_STEPS): boolean {
  return format <= MAP_FORMAT_VERSION && stepsFrom(format, steps) !== null;
}

function isStepMap(map: unknown): map is StepMap {
  if (typeof map !== 'object' || map === null) return false;
  const { main, subMaps } = map as Partial<StepMap>;
  const isScope = (scope: unknown) => typeof scope === 'object' && scope !== null && !Array.isArray(scope);
  return isScope(main) && subMaps instanceof Map && [...subMaps.values()].every(isScope);
}

/**
 * `map` in the current format: an older one lifted by `steps`, one after another. The format is the
 * one its documents name; a document that names none is passed over, for the parse stage to refuse.
 * Never throws: a step that does leaves the map unliftable.
 */
export function liftedMap(map: StepMap, steps: readonly FormatStep[] = FORMAT_STEPS): LiftedMap {
  const found = new Set<number>();
  for (const scope of [map.main, ...map.subMaps.values()]) {
    for (const document of Object.values(scope)) {
      const format = documentFormat(document);
      if (format !== null) found.add(format);
    }
  }
  const formats = [...found].sort((a, b) => a - b);
  const [format] = formats;
  const newest = formats.at(-1);
  if (format === undefined || newest === undefined) return { kind: 'current' };
  if (newest > MAP_FORMAT_VERSION) return { kind: 'newer', format: newest };
  if (format !== newest) return { kind: 'mixed', formats };
  if (format === MAP_FORMAT_VERSION) return { kind: 'current' };
  const chain = stepsFrom(format, steps);
  if (chain === null) return { kind: 'unliftable', format };
  try {
    const lifted: unknown = chain.reduce((at, step) => step.lift(at), map);
    return isStepMap(lifted) ? { kind: 'lifted', from: format, map: lifted } : { kind: 'unliftable', format };
  } catch {
    return { kind: 'unliftable', format };
  }
}
