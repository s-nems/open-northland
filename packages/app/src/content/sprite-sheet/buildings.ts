import type { BuildingTypeBinding, SpriteLayer } from '@open-northland/render';
import { diag } from '../../diag/index.js';
import type { WorldTribes } from '../../game/world-tribes.js';
import {
  type BuildingFamily,
  buildingBinding,
  candidateFamilies,
  growingBuildingBinding,
  referencedFamilyLayers,
} from '../building-gfx/index.js';
import { loadLayer, MissingAtlasError } from '../ir/load.js';
import type { ContentIr } from '../ir/rows.js';

/** The building half of the sheet: the per-tribe binding and exactly the family atlases it draws from. */
export interface BuildingSheet {
  readonly binding: BuildingTypeBinding;
  readonly families: Record<string, SpriteLayer>;
  /** Load `tribe`'s building pages and bind its buildings in {@link binding}; resolves with the pages it
   *  loaded, which the sheet's families take. */
  grow(tribe: number): Promise<Record<string, SpriteLayer>>;
}

/**
 * Load the building bodies of every tribe in `tribes`, the first of which is the base. Two reductions:
 * the first, over every family those tribes' rows name, says which atlases the winning rows actually draw
 * from, and the second rebuilds the binding over the ones that loaded, so a type whose page is missing
 * degrades to the base tribe's bob instead of drawing a stranger's frame id. Restricting the load to the
 * tribes a world fields is what keeps the page count off the whole content tree, not what makes it small:
 * a civilization costs roughly its own 15 house atlases, and a six-civilization world still wants half a
 * gigabyte of decoded pages.
 */
export async function loadBuildingSheet(
  ir: ContentIr | null,
  tribes: WorldTribes,
  shadowStems: ReadonlyMap<string, string>,
): Promise<BuildingSheet> {
  const families: Record<string, SpriteLayer> = {};
  /** Each page's load, in flight or done, which a later ask for the same page shares. */
  const pageLoads = new Map<string, Promise<void>>();
  const loadPage = (layer: string): Promise<void> => {
    let load = pageLoads.get(layer);
    if (load === undefined) {
      load = loadLayer(layer, shadowStems.get(layer)).then(
        (page) => {
          families[layer] = page;
        },
        (err: unknown) => {
          // A real decode bug still surfaces, and a later ask tries the page again.
          if (!(err instanceof MissingAtlasError)) {
            pageLoads.delete(layer);
            throw err;
          }
          // Undecoded content: the types on this page fall back to the base tribe's body, which looks
          // right enough to go unnoticed without a word here.
          diag.warn('content', `building page '${layer}' is not decoded - falling back`);
        },
      );
      pageLoads.set(layer, load);
    }
    return load;
  };
  /** Load the families of `of` its binding draws from; the loaded ones of them. */
  const loadFamilies = async (of: WorldTribes): Promise<BuildingFamily[]> => {
    const candidates = candidateFamilies(ir, of);
    const wanted = referencedFamilyLayers(buildingBinding(ir, of, candidates));
    await Promise.all(
      candidates.filter((family) => wanted.has(family.layer)).map((family) => loadPage(family.layer)),
    );
    return candidates.filter((family) => families[family.layer] !== undefined);
  };
  let loaded = await loadFamilies(tribes);
  const growing = growingBuildingBinding(ir, tribes, loaded);
  return {
    binding: growing.binding,
    families,
    async grow(tribe) {
      const before = new Set(Object.keys(families));
      const added = await loadFamilies([tribes[0], tribe]);
      const layers = new Set(loaded.map((family) => family.layer));
      loaded = [...loaded, ...added.filter((family) => !layers.has(family.layer))];
      growing.grow(tribe, loaded);
      return Object.fromEntries(Object.entries(families).filter(([layer]) => !before.has(layer)));
    },
  };
}
