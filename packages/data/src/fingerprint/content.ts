import type { ContentSet } from '../schema/content/content-set.js';
import { jsonFingerprint } from './json.js';

/** Installation paths, display names, render-only palettes, the night lights, the editor's landscape groups and the
 *  vertex colour table a map conversion reads do not identify simulation content. */
export function contentFingerprint(content: ContentSet): string {
  const {
    manifest,
    maps: _maps,
    sounds: _sounds,
    humanPalettes: _humanPalettes,
    landscapeGroups: _landscapeGroups,
    vertexPalette: _vertexPalette,
    nightLights: _nightLights,
    vehicleLanterns: _vehicleLanterns,
    ...tables
  } = content;
  return jsonFingerprint({
    format: 'open-northland-content-1',
    irVersion: manifest.version,
    tables: Object.fromEntries(
      Object.entries(tables).map(([table, rows]) => [
        table,
        rows.map((row: Record<string, unknown>) => {
          const { source: _source, ...fields } = row;
          if (table === 'goods' || table === 'jobs') delete fields.name;
          return fields;
        }),
      ]),
    ),
  });
}
