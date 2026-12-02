import type { SubMapId } from '@open-northland/data';
import { jsonFingerprint } from '@open-northland/data';
import type { ScriptDocument } from './script/document.js';
import { type DecodedTerrain, encodeTerrain } from './terrain/decoded.js';

/** The documents a map or one sub-map plays by: its terrain decoded, and its script as the schema
 *  parses it, which holds every set sorted; null for one without a script. */
export interface MapRules {
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument | null;
}

/** One sub-map's rules under its id. */
export interface SubMapRules extends MapRules {
  readonly id: SubMapId;
}

/** The field the format names a thing by for its author alone, wherever a script holds one. */
const LABEL_KEY = 'label';

/**
 * The SHA-256 of what the game reads of a map: the main map's terrain and script and, when the map
 * has sub-maps, each sub-map's by id in `meta.subMaps` order, which numbers the lowered sub-map
 * starts. Headers are left out, so a copy under another id matches its original, and so are the
 * author's `materials`, `picks` and labels. A terrain hashes as `encodeTerrain` writes it, so a
 * lane's stored width changes nothing. A map without sub-maps hashes its main map alone.
 */
export function mapRulesFingerprint(main: MapRules, subMaps: readonly SubMapRules[] = []): string {
  return jsonFingerprint({
    ...playedRules(main),
    ...(subMaps.length === 0 ? {} : { subMaps: subMaps.map(({ id, ...rules }) => [id, playedRules(rules)]) }),
  });
}

/**
 * The SHA-256 of what a room plays of a map: the main map's rules as {@link mapRulesFingerprint}
 * reads them, and the ids of its sub-maps in order, which number the main script's sub-map starts.
 * A room holds no sub-map and starts none, so it never hashes one; for a map without sub-maps this
 * equals `mapRulesFingerprint`.
 */
export function roomRulesFingerprint(main: MapRules, subMaps: readonly SubMapId[]): string {
  return jsonFingerprint({ ...playedRules(main), ...(subMaps.length === 0 ? {} : { subMaps }) });
}

function playedRules({ terrain, script }: MapRules): { readonly terrain: unknown; readonly script: unknown } {
  const { header: _header, materials: _materials, picks: _picks, ...played } = encodeTerrain(terrain);
  return { terrain: played, script: script === null ? null : playedScript(script) };
}

function playedScript(script: ScriptDocument): unknown {
  const { header: _header, ...rules } = script;
  return withoutLabels(rules);
}

function withoutLabels(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutLabels);
  if (typeof value !== 'object' || value === null) return value;
  const kept: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key !== LABEL_KEY) kept[key] = withoutLabels(entry);
  }
  return kept;
}
