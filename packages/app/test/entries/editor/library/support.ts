import { CONTENT_NAMES } from '../../../../../editor/test/fixtures/map.js';
import { LOWERING } from '../../../../../editor/test/io/support.js';
import { createLibraryClient, type LibraryClient } from '../../../../src/entries/editor/library/client.js';
import type { LibraryResponse } from '../../../../src/entries/editor/library/protocol.js';
import { type LibraryPort, serveLibrary } from '../../../../src/entries/editor/library/serve.js';
import type { SaveStore } from '../../../../src/entries/editor/save/serve.js';
import { SAVED, storeRevision } from '../save/support.js';

/** A library client whose worker's server runs in this thread over `open`, every message cloned as a
 *  post clones it, its transfers moved. */
export function libraryClientOver(open: () => SaveStore): LibraryClient {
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
    content: LOWERING,
    names: CONTENT_NAMES,
    desktopPort: () => null,
    revision: storeRevision,
  });
}
