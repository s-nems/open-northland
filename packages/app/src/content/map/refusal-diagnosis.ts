import type { StageRefusals } from '@open-northland/map-format';
import type { MapSource } from '../map-source/sources.js';
import type { AbsentMapFile } from './documents.js';

/** The most characters a diagnosis keeps of one text parameter: a parser's message quotes the file. */
const TEXT_PARAM_MAX = 200;

/** Where a refused map's files came from; `unlisted` for an id no source lists, whose files the boot
 *  asked the page's own content for. */
export type RefusedMapSource = 'shipped' | 'catalogue' | 'imported' | 'editor' | 'unlisted';

/**
 * What a log keeps of a refusal beside the sentence the player reads, which several reasons share:
 * the stage, its first reason with the place and parameters, how many more the stage found, the
 * documents the store did not serve with its status, and where the map's files came from.
 */
export interface RefusalDiagnosis {
  readonly stage: StageRefusals['stage'];
  readonly reason: string | null;
  readonly document: string | null;
  readonly subMap: string | null;
  readonly path: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly more: number;
  readonly absent: readonly AbsentMapFile[];
  readonly source: RefusedMapSource;
  readonly stale: boolean;
}

export function refusalDiagnosis(
  checked: StageRefusals,
  absent: readonly AbsentMapFile[],
  source: MapSource | null,
): RefusalDiagnosis {
  const [first] = checked.refusals;
  const params = Object.fromEntries(
    Object.entries(first?.params ?? {}).map(([name, value]) => [
      name,
      typeof value === 'string' ? value.slice(0, TEXT_PARAM_MAX) : value,
    ]),
  );
  return {
    stage: checked.stage,
    reason: first?.reason ?? null,
    document: first?.document ?? null,
    subMap: first?.subMap ?? null,
    path: first?.path.join('.') ?? '',
    params,
    more: Math.max(0, checked.refusals.length - 1) + checked.omitted,
    absent,
    source: sourceKind(source),
    stale: source?.stale === true,
  };
}

function sourceKind(source: MapSource | null): RefusedMapSource {
  if (source === null) return 'unlisted';
  if (source.editor === true) return 'editor';
  if (source.catalog !== undefined) return 'catalogue';
  return source.local === undefined ? 'shipped' : 'imported';
}
