import { type ContentSet, contentFingerprint, jsonFingerprint } from '@open-northland/data';
import { type LobbyCompatibility, PROTOCOL_VERSION } from '@open-northland/net-protocol';
import { CLIENT_BUILD, GAME_VERSION } from '@open-northland/platform/build-version';
import { mapFetch, type ServedMap } from './map-source/sources.js';
import { loadRealContent, mergeRealContent } from './real-content.js';
import {
  loadVerifiedMapDocuments,
  readVerifiedMapDocuments,
  type VerifiedMapDocuments,
  validMapId,
} from './transfer/index.js';
import { type ContentFetch, contentFetch } from './url.js';

/** The fingerprint of a content set: what it says, what it merges to once the real files overlay the
 *  catalog, and the authored names the scripts join against. A lobby takes it of the content as served
 *  and a replay of the merged set its sim ran on, so a lobby's and a replay's never compare. */
export function contentLobbyFingerprint(content: ContentSet): string {
  return jsonFingerprint({
    content: contentFingerprint(content),
    resolved: contentFingerprint(mergeRealContent(content).content),
    // Authored placements join script names against these.
    authoredNames: {
      goods: content.goods.map((row) => [row.typeId, row.name ?? row.id]),
      jobs: content.jobs.map((row) => [row.typeId, row.name ?? row.id]),
    },
  });
}

/** What a member reports for a room on `mapId`, null for a room whose map is still to be drawn. */
export async function loadLobbyCompatibility(
  mapId: string | null,
  fetchImpl: ContentFetch = contentFetch,
  client = CLIENT_BUILD,
  supplied?: VerifiedMapDocuments | null,
): Promise<LobbyCompatibility> {
  const mapFiles = async (): Promise<VerifiedMapDocuments | null> => {
    if (mapId === null) return null;
    validMapId(mapId);
    const documents =
      supplied === undefined
        ? await loadVerifiedMapDocuments(mapId, await mapFetch(mapId, fetchImpl))
        : supplied;
    if (documents !== null) readVerifiedMapDocuments(documents, mapId);
    return documents;
  };
  const [content, documents] = await Promise.all([loadRealContent(fetchImpl), mapFiles()]);
  if (content === null) throw new Error('Missing game content');
  return {
    content: contentLobbyFingerprint(content),
    map: documents?.fingerprint ?? null,
    client,
    version: GAME_VERSION,
    protocol: PROTOCOL_VERSION,
  };
}

/**
 * Which file of a room's game this game holds another version of, by the fingerprints the room's
 * lobby compared; null when it holds the same. A null fingerprint is one the room left no record of.
 * Files that do not load are left to whoever opens them to refuse.
 */
export async function foreignRoomFile(
  room: Pick<LobbyCompatibility, 'map'> & { readonly content: string | null },
  map: { readonly id: string; readonly served: ServedMap } | null,
  fetchImpl: ContentFetch = contentFetch,
): Promise<'content' | 'map' | null> {
  if (room.content !== null) {
    const content = await loadRealContent(fetchImpl);
    if (content !== null && contentLobbyFingerprint(content) !== room.content) return 'content';
  }
  // The served fingerprint covers the map's sub-maps too, which a room never plays: it proves only that
  // two maps are the same.
  if (room.map === null || map === null || map.served.rules === room.map) return null;
  const held = await loadVerifiedMapDocuments(map.id, map.served.fetch).catch(() => null);
  return held !== null && held.fingerprint !== room.map ? 'map' : null;
}
