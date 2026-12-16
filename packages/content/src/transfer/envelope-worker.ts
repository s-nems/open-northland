import { mapEnvelopeBytes, writeRoomEnvelope } from './envelope.js';
import type { EnvelopeRequest, EnvelopeResponse } from './envelopes.js';

const port = globalThis as unknown as {
  onmessage: ((event: MessageEvent<EnvelopeRequest>) => void) | null;
  postMessage(message: EnvelopeResponse, transfer?: Transferable[]): void;
};
port.onmessage = ({ data }) => {
  const { id, mapId, documents } = data;
  const failed = (error: unknown) => port.postMessage({ id, kind: 'failed', error: String(error) });
  if (data.kind === 'measure') {
    mapEnvelopeBytes(mapId, documents, data.files).then(
      (bytes) => port.postMessage({ id, kind: 'measured', bytes }),
      () => port.postMessage({ id, kind: 'measured', bytes: null }),
    );
    return;
  }
  writeRoomEnvelope(mapId, documents, data.listing, data.files).then(
    (envelope) => port.postMessage({ id, kind: 'written', envelope }, [envelope.compressed.buffer]),
    failed,
  );
};
