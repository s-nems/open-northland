import { documentFormat, FIRST_MAP_FORMAT, MAP_FORMAT_VERSION } from '../version.js';

/** The documents of the main map or of one sub-map as JSON, by document name. The names are the
 *  format's own at the version the documents are in, so a step may add, drop or rename one. */
export type StepScope = Readonly<Record<string, unknown>>;

/** A map's documents as a step reads and writes them. A room copy holds no sub-map. */
export interface StepMap {
  readonly main: StepScope;
  readonly subMaps: ReadonlyMap<string, StepScope>;
}

/** One migration step: a map's documents of the released format `from` rewritten in format
 *  `from + 1`, headers included. `packages/map-format/AGENTS.md` holds what a step must keep to. */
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

/** The formats the documents of `map` name, each once, ascending. */
function namedFormats(map: StepMap): number[] {
  const found = new Set<number>();
  for (const scope of [map.main, ...map.subMaps.values()]) {
    for (const document of Object.values(scope)) {
      const format = documentFormat(document);
      if (format !== null) found.add(format);
    }
  }
  return [...found].sort((a, b) => a - b);
}

/**
 * `map` in the current format: an older one lifted by `steps`, one after another. The format is the
 * one its documents name; a document that names none is passed over, for the parse stage to refuse.
 * Each step must leave every document that names a format in the next one, or the map is
 * unliftable: a step that forgot a header would otherwise be run again by the next reader. A map in
 * the current format is never handed to a step, so a second reader of lifted documents lifts nothing.
 * Never throws: a step that does leaves the map unliftable.
 */
export function liftedMap(map: StepMap, steps: readonly FormatStep[] = FORMAT_STEPS): LiftedMap {
  // A format below the first one that no step starts at is none: such a document is damaged, not
  // older, and the parse stage says so.
  const formats = namedFormats(map).filter(
    (format) => format >= FIRST_MAP_FORMAT || steps.some((step) => step.from === format),
  );
  const [format] = formats;
  const newest = formats.at(-1);
  if (format === undefined || newest === undefined) return { kind: 'current' };
  if (newest > MAP_FORMAT_VERSION) return { kind: 'newer', format: newest };
  if (format !== newest) return { kind: 'mixed', formats };
  if (format === MAP_FORMAT_VERSION) return { kind: 'current' };
  const chain = stepsFrom(format, steps);
  if (chain === null) return { kind: 'unliftable', format };
  try {
    let lifted = map;
    for (const step of chain) {
      const written: unknown = step.lift(lifted);
      if (!isStepMap(written)) return { kind: 'unliftable', format };
      const [next, other] = namedFormats(written);
      if (next !== step.from + 1 || other !== undefined) return { kind: 'unliftable', format };
      lifted = written;
    }
    return { kind: 'lifted', from: format, map: lifted };
  } catch {
    return { kind: 'unliftable', format };
  }
}
