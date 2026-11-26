import { mapEnvelopeBytes } from '../../../../../content/transfer/envelope.js';
import type { RoomMeasureRequest, RoomMeasureResponse } from './room-size.js';

const port = globalThis as unknown as {
  onmessage: ((event: MessageEvent<RoomMeasureRequest>) => void) | null;
  postMessage(message: RoomMeasureResponse): void;
};
port.onmessage = ({ data }) => {
  mapEnvelopeBytes(data.mapId, data.documents, data.files).then(
    (bytes) => port.postMessage({ id: data.id, bytes }),
    () => port.postMessage({ id: data.id, bytes: null }),
  );
};
