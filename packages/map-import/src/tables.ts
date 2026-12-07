import type { LoweringRows, MapConversionView } from '@open-northland/map-format';
import { type ScriptNames, scriptNames } from './script/names.js';
import { type TerrainTables, terrainTables } from './terrain/lift.js';

/** The content tables a conversion lifts every map with. */
export interface ConversionTables {
  readonly terrain: TerrainTables;
  /** The names a script holds, joined to the content's slugs. */
  readonly script: ScriptNames;
  /** The rows a lifted script's slugs lower back through, as the game lowers them. */
  readonly lowering: LoweringRows;
}

/** The tables of `view`, built once per conversion. */
export function conversionTables(view: MapConversionView): ConversionTables {
  return {
    terrain: terrainTables(view),
    script: scriptNames(view.joins, view.chests, view.vertexPalette),
    lowering: view.joins,
  };
}
