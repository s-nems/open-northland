import type { CustomItem, CustomPeople, MapBalance, SubMapId } from '@open-northland/data';
import { jsonFingerprint, jsonFingerprintAsync } from '@open-northland/data';
import type { ScriptDocument } from './script/document.js';
import { type DecodedTerrain, encodeTerrain } from './terrain/decoded.js';
import type { TerrainDocument } from './terrain/document.js';

/** The documents a map or one sub-map plays by: its terrain decoded, and its script as the schema
 *  parses it, which holds every set sorted; null for one without a script. */
export interface MapRules {
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument | null;
  /** The map's custom items, which change its content; absent for none. */
  readonly items?: readonly CustomItem[] | undefined;
  /** The map's custom peoples, which change its content; absent for none. */
  readonly peoples?: readonly CustomPeople[] | undefined;
  /** The map's own balancing values, which change its content; absent for none. */
  readonly balance?: MapBalance | undefined;
}

/** One sub-map's rules under its id. */
export interface SubMapRules extends MapRules {
  readonly id: SubMapId;
}

/** {@link MapRules} with the terrain as `encodeTerrain` writes it, for a caller that encoded it already. */
export interface EncodedMapRules {
  readonly terrain: TerrainDocument;
  readonly script: ScriptDocument | null;
  readonly items?: readonly CustomItem[] | undefined;
  readonly peoples?: readonly CustomPeople[] | undefined;
  readonly balance?: MapBalance | undefined;
}

/** One sub-map's encoded rules under its id. */
export interface EncodedSubMapRules extends EncodedMapRules {
  readonly id: SubMapId;
}

/** The field the format names a thing by for its author alone, wherever a script holds one. */
const LABEL_KEY = 'label';

/**
 * The SHA-256 of what the game reads of a map: the main map's terrain and script and, when the map
 * has sub-maps, each sub-map's by id in `meta.subMaps` order, which numbers the lowered sub-map
 * starts. Headers are left out, so a copy under another id matches its original, and so are the
 * author's `materials`, `picks`, labels and named counter values. A terrain hashes as `encodeTerrain` writes it, so a
 * lane's stored width changes nothing. A map without sub-maps hashes its main map alone.
 */
export function mapRulesFingerprint(main: MapRules, subMaps: readonly SubMapRules[] = []): string {
  return jsonFingerprint(
    mapRulesValue(
      encodedRules(main),
      subMaps.map(({ id, ...rules }) => ({ id, ...encodedRules(rules) })),
    ),
  );
}

/** {@link mapRulesFingerprint} of encoded terrains, through the platform's native digest. */
export function encodedRulesFingerprint(
  main: EncodedMapRules,
  subMaps: readonly EncodedSubMapRules[] = [],
): Promise<string> {
  return jsonFingerprintAsync(mapRulesValue(main, subMaps));
}

function mapRulesValue(main: EncodedMapRules, subMaps: readonly EncodedSubMapRules[]): unknown {
  return {
    ...playedRules(main),
    ...(subMaps.length === 0 ? {} : { subMaps: subMaps.map(({ id, ...rules }) => [id, playedRules(rules)]) }),
  };
}

/**
 * The SHA-256 of what a room plays of a map: the main map's rules as {@link mapRulesFingerprint}
 * reads them, and the ids of its sub-maps in order, which number the main script's sub-map starts.
 * A room holds no sub-map and starts none, so it never hashes one; for a map without sub-maps this
 * equals `mapRulesFingerprint`.
 */
export function roomRulesFingerprint(main: MapRules, subMaps: readonly SubMapId[]): string {
  return jsonFingerprint({
    ...playedRules(encodedRules(main)),
    ...(subMaps.length === 0 ? {} : { subMaps }),
  });
}

const encodedRules = ({ terrain, script, items, peoples, balance }: MapRules): EncodedMapRules => ({
  terrain: encodeTerrain(terrain),
  script,
  ...(items === undefined ? {} : { items }),
  ...(peoples === undefined ? {} : { peoples }),
  ...(balance === undefined ? {} : { balance }),
});

function playedRules({ terrain, script, items, peoples, balance }: EncodedMapRules): {
  readonly terrain: unknown;
  readonly script: unknown;
  readonly items?: readonly CustomItem[];
  readonly peoples?: readonly CustomPeople[];
  readonly balance?: MapBalance;
} {
  const { header: _header, materials: _materials, picks: _picks, ...played } = terrain;
  return {
    terrain: played,
    script: script === null ? null : playedScript(script),
    ...(items === undefined || items.length === 0 ? {} : { items }),
    ...(peoples === undefined || peoples.length === 0 ? {} : { peoples }),
    ...(balance === undefined ? {} : { balance }),
  };
}

function playedScript(script: ScriptDocument): unknown {
  const { header: _header, counters, sharedCounters, ...rules } = script;
  return withoutLabels({
    ...rules,
    ...(counters === undefined ? {} : { counters: counters.map(withoutNamedValues) }),
    ...(sharedCounters === undefined ? {} : { sharedCounters: sharedCounters.map(withoutNamedValues) }),
  });
}

/** A counter without the values its author named: a rule stores the number, never the name. */
function withoutNamedValues<Counter extends { readonly values?: unknown }>(
  counter: Counter,
): Omit<Counter, 'values'> {
  const { values: _values, ...played } = counter;
  return played;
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
