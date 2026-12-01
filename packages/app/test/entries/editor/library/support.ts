import {
  EDITOR_DOCUMENT_SUFFIX,
  type LoweringRows,
  type MapContentNames,
  type MapFileSuffix,
} from '@open-northland/data/map-format';
import { CONTENT_NAMES } from '../../../../../editor/test/fixtures/map.js';
import { LOWERING } from '../../../../../editor/test/io/support.js';
import { createLibraryClient, type LibraryClient } from '../../../../src/entries/editor/library/client.js';
import type { LibraryResponse } from '../../../../src/entries/editor/library/protocol.js';
import { type LibraryPort, serveLibrary } from '../../../../src/entries/editor/library/serve.js';
import type { SaveStore } from '../../../../src/entries/editor/save/serve.js';
import { pngHeaded } from '../../../support/png-head.js';
import { copiedModel, directLink, SAVED, saverOf, storeRevision } from '../save/support.js';

/** A picture's file of 1 x 1 px, as small as its header lets it be: the checks of a stored map read
 *  its bytes and sides, not its pixels. */
export const PNG = pngHeaded(1, 1, 1, 2, 3);

/** The fixture copy, its sub-map included, with a picture among its files, saved into the library. */
export async function savedWithPicture(open: () => SaveStore): Promise<void> {
  const model = copiedModel();
  const id = model.assetFiles.put({ type: 'image/png', bytes: PNG });
  model.setMeta(
    { ...model.meta, assets: [{ id, type: 'image/png', bytes: PNG.byteLength, width: 1, height: 1 }] },
    ['texts'],
  );
  await saverOf(model, false, () => directLink(open)).save();
}

/** A library client whose worker's server runs in this thread over `open`, every message cloned as a
 *  post clones it, its transfers moved; the fixture's content unless `content` and `names` are given. */
export function libraryClientOver(
  open: () => SaveStore,
  content: LoweringRows = LOWERING,
  names: MapContentNames = CONTENT_NAMES,
): LibraryClient {
  return createLibraryClient({
    connect: () => {
      let receive: (response: LibraryResponse) => void = () => undefined;
      const port: LibraryPort = {
        postMessage: (message, transfer = []) => {
          const moved = structuredClone(message, { transfer });
          queueMicrotask(() => receive(moved));
        },
        onmessage: null,
      };
      serveLibrary(port, { open, now: () => Date.parse(SAVED.at) });
      return {
        post: (request, transfer = []) => port.onmessage?.({ data: structuredClone(request, { transfer }) }),
        listen(onResponse) {
          receive = onResponse;
        },
        close: () => undefined,
      };
    },
    content,
    names,
    desktopPort: () => null,
    revision: storeRevision,
  });
}

/** The documents of a stored map as they read beside who the map is: no header and no editor's
 *  document names a map, and the meta document holds no identity or origin, which an imported map
 *  takes of its own. */
export function contents(files: ReadonlyMap<MapFileSuffix, Uint8Array>): Map<MapFileSuffix, unknown> {
  const decoder = new TextDecoder();
  return new Map(
    [...files].map(([suffix, bytes]) => {
      if (suffix.startsWith('.asset-')) return [suffix, bytes];
      const parsed = JSON.parse(decoder.decode(bytes));
      if (suffix === EDITOR_DOCUMENT_SUFFIX) return [suffix, { ...parsed, map: '' }];
      const { identity: _identity, origin: _origin, ...document } = parsed;
      return [suffix, { ...document, header: { ...document.header, map: '' } }];
    }),
  );
}
