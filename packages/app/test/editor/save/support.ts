import type { History } from '@open-northland/editor/history';
import { copyAsEditorMap, storedMapOf } from '@open-northland/editor/io';
import {
  type EditorDocument,
  type MapModel,
  openMapModel,
  readEditorDocument,
} from '@open-northland/editor/model';
import {
  EDITOR_DOCUMENT_SUFFIX,
  type MapDocuments,
  type MapFileSuffix,
  type MapFiles,
  type MetaDocument,
  validateMap,
} from '@open-northland/map-format';
import { CONTENT_NAMES, openedFixture } from '../../../../editor/test/fixtures/map.js';
import { LOWERING } from '../../../../editor/test/io/support.js';
import { browserInstalledMapStorage } from '../../../src/content/map-source/storage.js';
import { createInstalledMapStore, type InstalledMapStorage } from '../../../src/content/map-source/store.js';
import { documentsKey } from '../../../src/editor/save/documents-key.js';
import type { SaveResponse } from '../../../src/editor/save/protocol.js';
import {
  createMapSaver,
  type MapSaver,
  type MapSaverDeps,
  type SaveLink,
} from '../../../src/editor/save/saver.js';
import {
  type SavePort,
  type SaveServerDeps,
  type SaveStore,
  serveSaves,
} from '../../../src/editor/save/serve.js';
import { browserMapVersionStore } from '../../../src/editor/versions/browser.js';

export const COPY_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
export const MADE = { release: '0.9.1', at: '2026-11-25T16:00:00Z' };
export const SAVED = { release: '0.9.1', at: '2026-11-25T17:30:00Z' };
export const PACK = 'ab'.repeat(32);

/** The fixture map opened as a game map is: a copy under `COPY_ID` the library holds nothing of. */
export function copiedModel(): MapModel {
  return openMapModel(copyAsEditorMap(openedFixture().map, { id: COPY_ID, made: MADE, pack: PACK }));
}

/** The web budget of a test's library. */
export const BUDGET = 1024 * 1024;

/** The web storage, with the suffixes of every commit, and a commit it refuses on demand. */
export function watchedStorage(budget: number = BUDGET) {
  const storage = browserInstalledMapStorage();
  const commits: MapFileSuffix[][] = [];
  let refusal: unknown;
  const watched: InstalledMapStorage = {
    ...storage,
    async commit(drop, put, sources) {
      if (refusal !== undefined) {
        const refused = refusal;
        refusal = undefined;
        throw refused;
      }
      await storage.commit(drop, put, sources);
      commits.push(put.flatMap((map) => [...map.files.keys()]));
    },
  };
  return {
    storage,
    commits,
    refuseOnce: (error: unknown) => {
      refusal = error;
    },
    open: (): SaveStore => ({
      store: createInstalledMapStore(watched, { budget }),
      fullOf: 'browser',
      versions: browserMapVersionStore(),
    }),
  };
}

/** The worker's clock, which moves a millisecond on every reading. */
let clock = 0;

/** Store revisions are unique across the savers of a test, as UUIDs are. */
let revisions = 0;
export const storeRevision = (): string => `00000000-0000-4000-8000-${String(++revisions).padStart(12, '0')}`;

/** A link that runs the worker's server in this thread, every message cloned as a post clones it;
 *  once it hangs or died it takes no request, and once muted its answers never arrive. */
export function directLink(
  open: () => SaveStore,
  encodePreview?: SaveServerDeps['encodePreview'],
): SaveLink & { hang(): void; mute(): void; die(reason: string): void } {
  let receive: (response: SaveResponse) => void = () => undefined;
  let failed: (error: Error) => void = () => undefined;
  let dead = false;
  let muted = false;
  const port: SavePort = {
    postMessage: (message) =>
      queueMicrotask(() => {
        if (!muted) receive(structuredClone(message));
      }),
    onmessage: null,
  };
  serveSaves(port, { open, now: () => ++clock, ...(encodePreview === undefined ? {} : { encodePreview }) });
  return {
    post(request, transfer = []) {
      if (!dead) port.onmessage?.({ data: structuredClone(request, { transfer }) });
    },
    listen(onResponse, onFailure) {
      receive = onResponse;
      failed = onFailure;
    },
    close: () => undefined,
    hang() {
      dead = true;
    },
    mute() {
      muted = true;
    },
    die(reason) {
      dead = true;
      failed(new Error(reason));
    },
  };
}

/** A saver of `model` over `link`, stamping every save `SAVED` unless `stamp` says otherwise, that
 *  follows `history` when given and
 *  names a copy as `copyTitle` does, by default keeping the map's own title, against `names`, by
 *  default the fixture's; `restored` for a map a restore just wrote. */
export function saverOf(
  model: MapModel,
  stored: boolean,
  connect: () => SaveLink,
  {
    history,
    copyTitle = async () => null,
    keptMarks,
    preview,
    names = CONTENT_NAMES,
    restored,
    storeRevision: opened,
    storeKey,
    stamp = () => SAVED,
  }: Partial<
    Pick<
      MapSaverDeps,
      'copyTitle' | 'keptMarks' | 'preview' | 'names' | 'restored' | 'storeRevision' | 'storeKey' | 'stamp'
    >
  > & {
    readonly history?: History;
  } = {},
): MapSaver {
  return createMapSaver({
    model,
    stored,
    content: LOWERING,
    names,
    connect,
    desktopPort: () => null,
    stamp,
    revision: storeRevision,
    copyTitle,
    ...(history === undefined ? {} : { history }),
    ...(keptMarks === undefined ? {} : { keptMarks }),
    ...(preview === undefined ? {} : { preview }),
    ...(restored === undefined ? {} : { restored }),
    ...(opened === undefined ? {} : { storeRevision: opened }),
    ...(storeKey === undefined ? {} : { storeKey }),
  });
}

/** The documents' key of map `mapId` as `storage` holds it, as a page opening it reads them. */
export async function storedKey(storage: InstalledMapStorage, mapId: string): Promise<string> {
  const { files } = await storage.readMap(mapId);
  const decoder = new TextDecoder();
  const texts = new Map(
    [...files].flatMap(([suffix, bytes]) =>
      suffix.startsWith('.asset-') ? [] : [[suffix, decoder.decode(bytes)] as const],
    ),
  );
  return documentsKey(storedMapOf(texts));
}

/** What a storage holds of a map: its files, its documents as the validator reads them, and the
 *  editor's document as the editor reads it, null where it holds none. */
export async function storedMap(
  storage: InstalledMapStorage,
  mapId: string,
): Promise<{
  map: MapDocuments;
  meta: MetaDocument;
  editor: EditorDocument | null;
  files: ReadonlyMap<MapFileSuffix, Uint8Array>;
}> {
  const { files } = await storage.readMap(mapId);
  const decoder = new TextDecoder();
  const texts = new Map(
    [...files].flatMap(([suffix, bytes]) =>
      suffix.startsWith('.asset-') ? [] : [[suffix, decoder.decode(bytes)] as const],
    ),
  );
  const read = validateMap(
    { copy: 'whole', ...storedMapOf(texts), assets: null } satisfies MapFiles,
    CONTENT_NAMES,
  );
  if (read.map === null) throw new Error(`the stored map does not open: ${JSON.stringify(read)}`);
  const editorText = texts.get(EDITOR_DOCUMENT_SUFFIX);
  const editor = editorText === undefined ? null : readEditorDocument(editorText, mapId);
  if (editor?.kind === 'dropped') throw new Error(`the stored editor document is ${editor.reason}`);
  return { map: read.map, meta: read.map.meta, editor: editor?.document ?? null, files };
}
