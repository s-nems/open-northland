import type { LoweringRows, MapContentNames, MapFileSuffix } from '@open-northland/data/map-format';
import { copyAsEditorMap, saveMap } from '@open-northland/editor/io';
import { openMapModel } from '@open-northland/editor/model';
import { inBin, MapStorageFullError } from '../../../content/map-source/installed.js';
import { loadMapDocuments } from '../save/documents.js';
import { editorRecord, savedFiles } from '../save/record.js';
import type { SaveStore } from '../save/serve.js';
import type { CopyFailure, LibraryRequest, LibraryResponse } from './protocol.js';

export interface LibraryServerDeps {
  /** The platform's map store, on desktop over the port the page handed over. */
  readonly open: (desktop: MessagePort | null) => SaveStore;
  readonly now: () => number;
}

/** What the worker's global scope and a test's stand-in share. */
export interface LibraryPort {
  postMessage(message: LibraryResponse): void;
  onmessage: ((event: { readonly data: LibraryRequest }) => void) | null;
}

interface Session {
  readonly save: SaveStore;
  readonly content: LoweringRows;
  readonly names: MapContentNames;
}

/** A copy the worker refused, with what the author is told. */
class CopyRefused extends Error {
  constructor(readonly failure: CopyFailure) {
    super(`The map was not copied (${failure.kind})`);
  }
}

/**
 * Serves the library's copies („Powiel”) off the page's thread: it reads a library map's documents
 * and files through the store, checks them as the editor opens a map, and stores them as a new
 * editor map under the copy's identity, through the store's `install`. Requests run one after
 * another; a refused copy leaves the library as it was.
 */
export function serveLibrary(port: LibraryPort, deps: LibraryServerDeps): void {
  let session: Session | null = null;
  let queue: Promise<void> = Promise.resolve();
  port.onmessage = ({ data }) => {
    if (data.kind === 'open') {
      session = { save: deps.open(data.desktop), content: data.content, names: data.names };
      return;
    }
    const opened = session;
    queue = queue.then(async () => {
      try {
        if (opened === null) throw new Error('a copy was asked for before the library opened');
        port.postMessage({ kind: 'copied', id: data.id, mapId: await copy(opened, data, deps) });
      } catch (error) {
        port.postMessage({ kind: 'refused', id: data.id, failure: failureOf(error) });
      }
    });
  };
}

type CopyOrder = Extract<LibraryRequest, { kind: 'copy' }>;

async function copy(session: Session, order: CopyOrder, deps: LibraryServerDeps): Promise<string> {
  const { store, fullOf } = session.save;
  const record = (await store.list()).find(
    (item) => item.mapId === order.mapId && item.source === 'editor' && !inBin(item),
  );
  if (record === undefined) throw new CopyRefused({ kind: 'removed' });
  if (record.revision !== order.revision) throw new CopyRefused({ kind: 'changed' });
  const loaded = await loadMapDocuments(order.mapId, session.names, store.fetchFor(record));
  if (loaded.map === null) throw new CopyRefused({ kind: 'unreadable' });
  const model = openMapModel(copyAsEditorMap(loaded.map, order.copy), loaded.assets);
  const save = saveMap(model, [], null, {
    stamp: order.copy.made,
    assetFile: (id) => loaded.assets.get(id),
    content: session.content,
  });
  if (save === null) throw new Error('a new map wrote no document');
  const files = savedFiles(save);
  const sizes = new Map<MapFileSuffix, number>(
    [...files].map(([suffix, bytes]) => [suffix, bytes.byteLength]),
  );
  const copied = editorRecord(model, save, sizes, order.storeRevision, deps.now());
  try {
    await store.install(copied.mapId, [{ record: copied, files }]);
  } catch (error) {
    throw error instanceof MapStorageFullError
      ? new CopyRefused({ kind: 'full', where: fullOf, needs: copied.size })
      : error;
  }
  return copied.mapId;
}

function failureOf(error: unknown): CopyFailure {
  if (error instanceof CopyRefused) return error.failure;
  return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
}
