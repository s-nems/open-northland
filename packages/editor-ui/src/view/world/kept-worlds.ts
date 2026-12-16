import type { LoweredMapScript, TerrainEntities } from '@open-northland/data';
import type { EditorTerrain } from '@open-northland/editor/model';
import type { EditorWorld } from './build.js';
import { samePlain } from './same-plain.js';

/** Editor design value: how many worlds of the documents of late requests the builder keeps, which an
 *  undo or a redo back to them gets without a build. Sharing their equal parts, each holds what it
 *  changed, about 8 MB for a unit moved on a 650 x 650 map. */
export const KEPT_WORLDS = 3;

/** What a world is built of: the terrain's lanes by their key, and the rest whole. */
export interface WorldDocuments {
  /** The key of the terrain's lanes (`terrain-key.ts`). */
  readonly lanes: string;
  readonly names: EditorTerrain['names'];
  readonly fish: EditorTerrain['fish'];
  readonly script: LoweredMapScript | null;
  readonly entities: TerrainEntities | null;
}

/** The worlds of the documents of late requests, the newest last. */
export interface KeptWorlds {
  /** The world kept of `documents`, which then counts as the newest; null for none. */
  find(documents: WorldDocuments): EditorWorld | null;
  /** Keeps `world` of `documents` as the newest, letting the oldest go past {@link KEPT_WORLDS}. */
  keep(documents: WorldDocuments, world: EditorWorld): void;
  /** The newest world kept; null for none. */
  newest(): EditorWorld | null;
  clear(): void;
}

const sameDocuments = (a: WorldDocuments, b: WorldDocuments): boolean =>
  // By their 64-bit key alone: an exact check would keep every world's lanes, megabytes each, against
  // a collision near 2^-64 a comparison.
  a.lanes === b.lanes &&
  samePlain(a.names, b.names) &&
  samePlain(a.fish, b.fish) &&
  samePlain(a.script, b.script) &&
  samePlain(a.entities, b.entities);

export function createKeptWorlds(): KeptWorlds {
  const kept: { readonly documents: WorldDocuments; readonly world: EditorWorld }[] = [];
  return {
    find(documents) {
      const at = kept.findIndex((entry) => sameDocuments(entry.documents, documents));
      const [entry] = at === -1 ? [] : kept.splice(at, 1);
      if (entry === undefined) return null;
      kept.push(entry);
      return entry.world;
    },
    keep(documents, world) {
      kept.push({ documents, world });
      if (kept.length > KEPT_WORLDS) kept.shift();
    },
    newest: () => kept.at(-1)?.world ?? null,
    clear() {
      kept.length = 0;
    },
  };
}
