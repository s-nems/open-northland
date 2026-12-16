import { measureRoomEnvelope, writeRoomEnvelope } from './envelope.js';
import type { EnvelopeRequest, EnvelopeResponse } from './envelopes.js';

const port = globalThis as unknown as {
  onmessage: ((event: MessageEvent<EnvelopeRequest>) => void) | null;
  postMessage(message: EnvelopeResponse, transfer?: Transferable[]): void;
};
port.onmessage = ({ data }) => {
  const { id, mapId, documents, listing } = data;
  const failed = (error: unknown) => port.postMessage({ id, kind: 'failed', error: String(error) });
  if (data.kind === 'measure') {
    measureRoomEnvelope(mapId, documents, listing, data.files, new Set(data.heldFilms)).then(
      (measure) => port.postMessage({ id, kind: 'measured', measure }),
      () => port.postMessage({ id, kind: 'measured', measure: null }),
    );
    return;
  }
  writeRoomEnvelope(mapId, documents, listing, data.files).then(
    (envelope) => port.postMessage({ id, kind: 'written', envelope }, [envelope.compressed.buffer]),
    failed,
  );
};
