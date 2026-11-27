import type { LoweringRows, MapContentNames } from '@open-northland/data/map-format';
import { CONTENT_NAMES } from '../../../../../editor/test/fixtures/map.js';
import { LOWERING } from '../../../../../editor/test/io/support.js';
import { createLibraryClient, type LibraryClient } from '../../../../src/entries/editor/library/client.js';
import type { LibraryResponse } from '../../../../src/entries/editor/library/protocol.js';
import { type LibraryPort, serveLibrary } from '../../../../src/entries/editor/library/serve.js';
import type { SaveStore } from '../../../../src/entries/editor/save/serve.js';
import { copiedModel, directLink, SAVED, saverOf, storeRevision } from '../save/support.js';

/** A picture's file, as small as a PNG's signature lets it be: the checks of a stored map read its
 *  bytes, not its pixels. */
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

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
