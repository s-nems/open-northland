import type { DecodedTerrain, MapContentNames } from '@open-northland/data/map-format';
import { gameStageFindings } from '@open-northland/editor/check';
import { decodedTerrainOf, type EditorTerrain, type MapContent } from '@open-northland/editor/model';
import { changed } from '../../save/changes.js';
import type { CheckRequest, CheckResponse } from './protocol.js';

/** What the worker's global scope and a test's stand-in share. */
export interface CheckPort {
  postMessage(message: CheckResponse): void;
  onmessage: ((event: { readonly data: CheckRequest }) => void) | null;
}

interface Session {
  map: MapContent;
  readonly names: MapContentNames;
  /** Each terrain in the format's form, until a change puts another terrain in its scope. */
  readonly decoded: WeakMap<EditorTerrain, DecodedTerrain>;
}

/**
 * Serves the checks of one open map off the page's thread: it keeps a copy of the map's lanes and
 * documents, which each request brings up to date with what changed, and reads it through the game's
 * stages. A terrain is turned into the format's form again only once a change replaced it.
 */
export function serveChecks(port: CheckPort): void {
  let session: Session | null = null;
  port.onmessage = ({ data }) => {
    if (data.kind === 'open') {
      session = { map: data.map, names: data.names, decoded: new WeakMap() };
      return;
    }
    try {
      if (session === null) throw new Error('a check was asked for before its map');
      for (const change of data.changes) session.map = changed(session.map, change);
      port.postMessage({ kind: 'checked', id: data.id, findings: findingsOf(session) });
    } catch (error) {
      port.postMessage({ kind: 'failed', id: data.id, message: String(error) });
    }
  };
}

function findingsOf({ map, names, decoded }: Session) {
  return gameStageFindings(map, names, ({ terrain }) => {
    let held = decoded.get(terrain);
    if (held === undefined) {
      held = decodedTerrainOf(terrain);
      decoded.set(terrain, held);
    }
    return held;
  });
}
