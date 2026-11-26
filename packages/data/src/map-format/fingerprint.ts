import { jsonFingerprint } from '../fingerprint/json.js';
import type { ScriptDocument } from './script.js';
import { type DecodedTerrain, encodeTerrain } from './terrain-lanes.js';

/** The documents a map plays by: its terrain decoded, and its script as the schema parses it, which
 *  holds every set sorted; null for a map without a script. */
export interface MapRules {
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument | null;
}

/** The field the format names a thing by for its author alone, wherever a script holds one. */
const LABEL_KEY = 'label';

/**
 * The SHA-256 of what the game reads of a map's terrain and script: without headers, so a copy under
 * another id matches its original, and without the author's `materials`, `picks` and labels. The
 * terrain hashes as `encodeTerrain` writes it, so a lane's stored width changes nothing.
 */
export function mapRulesFingerprint({ terrain, script }: MapRules): string {
  const { header: _header, materials: _materials, picks: _picks, ...played } = encodeTerrain(terrain);
  return jsonFingerprint({ terrain: played, script: script === null ? null : playedScript(script) });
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
