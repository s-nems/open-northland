import type { ContentSet } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type { BuildingLookBinding, LookArt, SpriteLayer } from '@open-northland/render';
import { HOUSE_BOB } from '../building-gfx/families.js';
import {
  bindLookArt,
  type LookRows,
  type LookSource,
  lookDoors,
  lookPages,
  lookRows,
  lookSources,
} from '../building-gfx/index.js';
import { loadLayer, MissingAtlasError } from '../ir/load.js';
import type { ContentIr } from '../ir/rows.js';

/** The building looks a world draws: its content, whose `buildingLooks` rows the binding indexes, and the
 *  looks whose art loads before its first frame. */
export interface WorldLooks {
  readonly content: ContentSet;
  readonly load: Iterable<number>;
}

/** The building half of the sheet: the per-look binding and exactly the atlas pages it draws from. */
export interface BuildingSheet {
  readonly binding: BuildingLookBinding;
  readonly families: Record<string, SpriteLayer>;
  /** The record each look draws from, by look row. */
  readonly sources: readonly (LookSource | undefined)[];
  /** Load the pages of the `looks` not drawn yet into {@link families}, then bind their art in
   *  {@link binding}; resolves with whether it bound a look it had not. */
  grow(looks: Iterable<number>): Promise<boolean>;
}

/**
 * Load the art of the looks `world` names. A look draws only from the pages that loaded, so a look whose
 * page is missing keeps the default house rather than a stranger's frame id. Loading by look is what
 * keeps the page count off the whole content tree: a civilization costs roughly its own 15 house
 * atlases, and a wonder page alone runs to tens of megabytes decoded.
 */
export async function loadBuildingSheet(
  ir: ContentIr | null,
  world: WorldLooks | undefined,
  shadowStems: ReadonlyMap<string, string>,
): Promise<BuildingSheet> {
  const sources = world === undefined ? [] : lookSources(world.content, ir);
  const byLook: (LookArt | undefined)[] = sources.map(() => undefined);
  const doorByBody = world === undefined ? {} : lookDoors(world.content, sources, ir);
  const binding: BuildingLookBinding = {
    byLook,
    default: HOUSE_BOB,
    ...(Object.keys(doorByBody).length > 0 ? { doorByBody } : {}),
  };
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
          // Undecoded content: the looks on this page draw the default house, which looks wrong enough
          // to be noticed, so say why.
          diag.warn('content', `building page '${layer}' is not decoded - falling back`);
        },
      );
      pageLoads.set(layer, load);
    }
    return load;
  };
  const grow: BuildingSheet['grow'] = async (looks) => {
    // A house draws the look it rises into while it upgrades, so the line above each look comes along.
    const wanted = new Set<number>();
    for (const look of looks) {
      wanted.add(look);
      for (const upgraded of Object.values(sources[look]?.upgrades ?? {})) wanted.add(upgraded);
    }
    const lacking: { readonly look: number; readonly source: LookSource; readonly rows: LookRows }[] = [];
    for (const look of wanted) {
      const source = byLook[look] === undefined ? sources[look] : undefined;
      const rows = source === undefined ? undefined : lookRows(ir, source);
      if (source !== undefined && rows !== undefined) lacking.push({ look, source, rows });
    }
    await Promise.all(lacking.flatMap(({ rows }) => [...lookPages(rows)].map(loadPage)));
    // Bound in one step once every page is in, so no frame between draws a look whose page the sheet
    // lacks. An ask running beside this one may have bound a look first.
    const unbound = lacking.filter(({ look }) => byLook[look] === undefined);
    const loaded = new Set(Object.keys(families));
    for (const { look, source, rows } of unbound) byLook[look] = bindLookArt(rows, source, loaded);
    return unbound.length > 0;
  };
  await grow(world?.load ?? []);
  return { binding, families, sources, grow };
}
