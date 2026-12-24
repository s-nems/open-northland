import { animalLayers } from '../animal-gfx/index.js';
import { HOUSE_ATLAS, TREE_ATLAS, VIKING_TRIBE } from '../building-gfx/index.js';
import { INDEXED_CHARACTER_PALETTE } from '../catalog/roster.js';
import { shadowStemsByAtlasStem } from '../ir/joins.js';
import { loadLayer } from '../ir/load.js';
import type { ContentIr } from '../ir/rows.js';
import { loadVehicleFamilies } from '../vehicle-gfx/index.js';
import { loadLookLayers, resolveLooks } from './character-looks.js';
import { sharedFamilies } from './world-families.js';

/**
 * Starts the pages every world's sheet draws whatever its map fields (the wildlife, the vehicles, the
 * effects and the base people, whom every world brings), so the sheet workers decode them while the page
 * still reads the map. The sheet's own loaders then share these loads and tell what fails of them;
 * a missing body is told by both.
 */
export function warmWorldSheet(ir: ContentIr): void {
  const shadowStems = shadowStemsByAtlasStem(ir);
  const looks = resolveLooks(
    ir,
    [VIKING_TRIBE],
    ir.humanPalettes === undefined ? undefined : INDEXED_CHARACTER_PALETTE,
  );
  const baseLooks = [...looks.values()].flatMap((bySpec) => [...bySpec.values()].flat());
  const loads: readonly Promise<unknown>[] = [
    ...[TREE_ATLAS, HOUSE_ATLAS, ...sharedFamilies(ir).stems].map((stem) =>
      loadLayer(stem, shadowStems.get(stem)),
    ),
    animalLayers(ir),
    loadVehicleFamilies(ir),
    loadLookLayers(baseLooks),
  ];
  for (const load of loads) load.catch(() => undefined);
}
