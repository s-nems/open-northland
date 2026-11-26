import { once } from 'node:events';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { ASSET_MAX_BYTES, MAX_MAP_ASSET_BYTES } from '@open-northland/data/map-format';
import { PROTOCOL_VERSION, type RoomSettings, type ServerMessage } from '@open-northland/net-protocol';
import { vi } from 'vitest';
import { WebSocket } from 'ws';
import { LobbyTransfers } from '../../../net-server/src/relay/lobby/transfers.js';
import type { Member, Refusal } from '../../../net-server/src/relay/member.js';
import { TEST_COMPATIBILITY } from '../../../net-server/test/support/compatibility.js';
import { SEATS, SETTINGS } from '../../../net-server/test/support/message-stage.js';
import { createRoomMapTransfer, loadVerifiedMapDocuments } from '../../src/content/transfer/index.js';
import { scriptDocument } from './catalog-maps.js';
import { filesMeta, pictureAsset, pictureOf, storedMap } from './map-envelope.js';
import { incompressibleText } from './noise.js';

const MS_PER_SECOND = 1000;
const BITS_PER_BYTE = 8;
/** How often a link hands on what its rate allows. */
const LINK_TICK_MS = 10;
/** How many ticks of its rate a link queues before it stops reading from its sender. */
const LINK_QUEUE_TICKS = 50;

/** Forwards `from` to `to` at no more than `bytesPerTick` each tick, holding `from` back meanwhile. */
function pace(from: Socket, to: Socket, bytesPerTick: number): void {
  const queue: Buffer[] = [];
  let queued = 0;
  from.on('data', (chunk: Buffer) => {
    queue.push(chunk);
    queued += chunk.length;
    if (queued > bytesPerTick * LINK_QUEUE_TICKS) from.pause();
  });
  const timer = setInterval(() => {
    let budget = bytesPerTick;
    while (budget > 0 && queue.length > 0) {
      const [chunk] = queue;
      if (chunk === undefined) break;
      const part = chunk.length <= budget ? chunk : chunk.subarray(0, budget);
      to.write(part);
      budget -= part.length;
      queued -= part.length;
      if (part === chunk) queue.shift();
      else queue[0] = chunk.subarray(part.length);
    }
    if (queued <= (bytesPerTick * LINK_QUEUE_TICKS) / 2) from.resume();
  }, LINK_TICK_MS);
  const stop = () => clearInterval(timer);
  from.on('close', stop);
  to.on('close', stop);
}

/** A TCP link to `port` that carries no more than `bitsPerSecond` each way, as a home line does. */
export async function throttledLink(
  port: number,
  bitsPerSecond: number,
): Promise<{ port: number; server: Server }> {
  const bytesPerTick = Math.max(
    1,
    Math.round((bitsPerSecond / BITS_PER_BYTE) * (LINK_TICK_MS / MS_PER_SECOND)),
  );
  const server = createServer((near) => {
    const far = connect(port, '127.0.0.1');
    for (const socket of [near, far]) socket.on('error', () => undefined);
    near.on('close', () => far.destroy());
    far.on('close', () => near.destroy());
    pace(far, near, bytesPerTick);
    pace(near, far, bytesPerTick);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no link port');
  return { port: address.port, server };
}

/** The privates of the relay's lobby transfers the earlier behaviour reads. */
interface TransfersView {
  settings(): RoomSettings;
  keptMap(): { readonly message: ServerMessage } | null;
  creator(): Member | null;
  readonly started: boolean;
  readonly mapRequests: WeakMap<Member, number>;
  tooSoon(requests: WeakMap<Member, number>, member: Member, now: number): boolean;
  deliver(member: Member, message: ServerMessage): void;
}

/**
 * Gives the relay host the map requests of the relay deployed before the waiting list, as a test
 * double: a copy for every ask that clears the cooldown, while the last may still download, and the
 * creator asked again for every ask while no copy is kept.
 */
export function withRelayBeforeTheWaitingList(): () => void {
  const spy = vi.spyOn(LobbyTransfers.prototype, 'requestMap').mockImplementation(function (
    this: LobbyTransfers,
    member: Member,
    now: number,
  ): Refusal {
    const self = this as unknown as TransfersView;
    if (self.settings().mapOrigin === undefined) return { code: 'mapDeliveryOff' };
    const kept = self.keptMap();
    const creator = self.creator();
    if (kept === null) {
      if (self.started) return { code: 'mapNotKept' };
      if (creator === null || !creator.connected) return { code: 'mapProviderAway' };
      if (creator === member) return { code: 'creatorHasMap' };
    }
    if (self.tooSoon(self.mapRequests, member, now)) return { code: 'retryTooSoon' };
    if (kept !== null) self.deliver(member, kept.message);
    else if (creator !== null) self.deliver(creator, { kind: 'mapRequest', from: member.nick });
    return null;
  });
  return () => spy.mockRestore();
}

const MIB = 1024 * 1024;
/** Words gzip keeps at about three quarters: with 24 MiB of files, about 35 MB of transfer text, the
 *  wire size of the largest corpus map with 24 MiB of files. */
const WORDS_AT_CAP = 1.45 * MIB;
/** A map of the island at the relay's cap: 24 MiB of pictures gzip cannot shrink and words beside. */
export async function mapAtCap() {
  const size = ASSET_MAX_BYTES['image/png'];
  const pictures = Array.from({ length: MAX_MAP_ASSET_BYTES / size }, (_, at) => pictureOf(size, at, true));
  const files = pictures.map((bytes) => ({ asset: pictureAsset(bytes), bytes }));
  const words = { section: 'playermisc', key: 'text', values: [incompressibleText(WORDS_AT_CAP)] };
  const script = scriptDocument('island', { unparsed: [words] });
  const store = storedMap(filesMeta(files.map((each) => each.asset)), files, script);
  const handle = await loadVerifiedMapDocuments('island', store);
  if (handle === null) throw new Error('no map');
  return { store, fingerprint: handle.fingerprint };
}

/** The room's settings: the island, served by the creator's page as a mod map. */
const ROOM: RoomSettings = { ...SETTINGS, world: { kind: 'map', mapId: 'island' }, mapOrigin: 'mod' };
const MAPS_INDEX = '/maps-index.json';

/** One player's page: a socket to the relay and the room map transfer on it. */
export interface Player {
  readonly nick: string;
  /** When the player first asked for the map and when it held it verified, ms on the test's clock. */
  readonly askedAt: () => number | null;
  readonly verifiedAt: () => number | null;
  /** The close the relay ended its socket with, null while open. */
  readonly closed: () => readonly [number, string] | null;
  readonly errors: Error[];
  /** The map copies the player uploaded. */
  readonly uploads: () => number;
  leave(): void;
}

/** A player on `port` that creates the room for `map`, or joins room `roomId` lacking it. */
export async function player(
  port: number,
  nick: string,
  role: { readonly map: Awaited<ReturnType<typeof mapAtCap>> } | { readonly roomId: string },
): Promise<Player & { readonly roomId: () => string | null }> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  socket.on('error', () => undefined);
  let closed: readonly [number, string] | null = null;
  socket.on('close', (code, reason) => {
    closed = [code, String(reason)];
  });
  await once(socket, 'open');
  const send = (message: unknown) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const creates = 'map' in role;
  const shipped: typeof fetch = async (input) =>
    String(input) === MAPS_INDEX
      ? Response.json(
          creates
            ? [
                {
                  id: 'island',
                  fingerprint: role.map.fingerprint,
                  minimap: false,
                  provenance: { kind: 'mod', folder: 'island' },
                },
              ]
            : [],
        )
      : creates
        ? role.map.store(input)
        : new Response(null, { status: 404 });
  let askedAt: number | null = null;
  let verifiedAt: number | null = null;
  let roomId: string | null = null;
  const errors: Error[] = [];
  let uploads = 0;
  const transfer = createRoomMapTransfer({
    client: {
      nick,
      sendBlob: (upload) => {
        uploads++;
        send({ kind: 'blob', ...upload });
      },
      requestMap: () => {
        askedAt ??= performance.now();
        send({ kind: 'requestMap' });
      },
    },
    onVerified: (documents) => {
      if (documents !== null && !creates) verifiedAt ??= performance.now();
    },
    onError: (error) => errors.push(error),
    fetchImpl: shipped,
    mapFetch: async () => shipped,
    findSource: async () => null,
    cacheRead: async () => null,
    cacheWrite: async () => undefined,
  });
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    // The relay closes a member that stops answering its pings.
    if (message.kind === 'ping') send({ kind: 'pong', t: message.t });
    else if (message.kind === 'room') {
      roomId = message.room.id;
      transfer.observe(message.room);
    } else transfer.observeBlob(message);
  });
  const welcomed = new Promise<void>((resolve) => socket.once('message', () => resolve()));
  send({ kind: 'hello', protocol: PROTOCOL_VERSION, token: `token-${nick}-0123456789`, nick });
  await welcomed;
  if (creates) send({ kind: 'createRoom', settings: ROOM, seats: SEATS });
  else send({ kind: 'joinRoom', roomId: role.roomId });
  send({
    kind: 'setCompatibility',
    compatibility: { ...TEST_COMPATIBILITY, map: creates ? role.map.fingerprint : null },
  });
  return {
    nick,
    askedAt: () => askedAt,
    verifiedAt: () => verifiedAt,
    closed: () => closed,
    errors,
    uploads: () => uploads,
    roomId: () => roomId,
    leave: () => {
      transfer.dispose();
      socket.terminate();
    },
  };
}

/** Resolves once `test` holds, polled, or rejects after `timeoutMs`. */
export async function until(test: () => boolean, timeoutMs: number): Promise<void> {
  const POLL_MS = 100;
  const start = performance.now();
  while (!test()) {
    if (performance.now() - start > timeoutMs) throw new Error('timed out');
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** A member on `port` that joins room `roomId`, asks for the map and leaves before a copy can land,
 *  `times` over, `pauseMs` apart: each time a new member to the relay. It stops once the room refuses
 *  it, as a room its creator left does. */
export async function joinAskLeave(
  port: number,
  roomId: string,
  times: number,
  pauseMs: number,
): Promise<void> {
  const ASK_TO_LEAVE_MS = 100;
  for (let at = 0; at < times; at++) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.on('error', () => undefined);
    await once(socket, 'open');
    const send = (message: unknown) => socket.send(JSON.stringify(message));
    const joined = new Promise<boolean>((resolve) => {
      socket.on('message', (data) => {
        const message = JSON.parse(String(data)) as ServerMessage;
        if (message.kind === 'room') resolve(true);
        else if (message.kind === 'rejected' && message.of === 'joinRoom') resolve(false);
      });
      socket.on('close', () => resolve(false));
    });
    send({ kind: 'hello', protocol: PROTOCOL_VERSION, token: `token-looper-${at}-0123456789`, nick: 'Lech' });
    send({ kind: 'joinRoom', roomId });
    const inRoom = await joined;
    if (inRoom) {
      send({ kind: 'requestMap' });
      await new Promise((resolve) => setTimeout(resolve, ASK_TO_LEAVE_MS));
      send({ kind: 'leaveRoom' });
    }
    socket.close();
    if (!inRoom) return;
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
}
