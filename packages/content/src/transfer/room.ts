import type { MapProvenance } from '@open-northland/data';
import {
  type ClientMessage,
  type RoomView,
  type ServerMessage,
  TRANSFER_REQUEST_COOLDOWN_MS,
} from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
import { MAPS_INDEX_URL, parseMapsIndex } from '../map/maps-index.js';
import { installAnnouncedCatalogMap } from '../map-source/install.js';
import { findMapSource, mapFetch } from '../map-source/sources.js';
import { type ContentFetch, contentFetch } from '../url.js';
import { loadPersistedMap, persistedMapOrigin, persistVerifiedMap } from './cache.js';
import {
  type DeliverableMapOrigin,
  decodeMapTransfer,
  encodeMapTransfer,
  isDeliverableMapOrigin,
  type LeftOut,
  mapDeliveryAllowed,
} from './codec.js';
import {
  loadVerifiedMapDocuments,
  missingFilms,
  readVerifiedMapDocuments,
  type VerifiedMapDocuments,
} from './documents.js';
import type { EnvelopeWriter } from './envelopes.js';

type Upload = Omit<Extract<ClientMessage, { kind: 'blob' }>, 'kind'>;

/** What the player sees while a received map is verified. The verify blocks the page, so `show`
 *  resolves only once the notice has painted. */
export interface MapVerifyNotice {
  show(): Promise<void>;
  hide(): void;
}
/** Origins whose map the creator deposits on the relay before anyone asks: the ones only a player's
 *  copy can provide. */
const DEPOSITED_ORIGINS = ['user', 'mod'] as const satisfies readonly DeliverableMapOrigin[];
function isDepositedOrigin(kind: unknown): kind is (typeof DEPOSITED_ORIGINS)[number] {
  return DEPOSITED_ORIGINS.some((origin) => origin === kind);
}
const SILENT_VERIFY_NOTICE: MapVerifyNotice = { show: async () => undefined, hide: () => undefined };
const MS_PER_MINUTE = 60_000;
/** How long a member waits for the room's map after its first ask before it gives up. It allows a copy
 *  at the relay's cap to go up and come down, each in half of it: at least about 2.4 Mbit/s each way.
 *  An editor design value. */
export const MAP_DELIVERY_PATIENCE_MINUTES = 5;
export const MAP_DELIVERY_PATIENCE_MS = MAP_DELIVERY_PATIENCE_MINUTES * MS_PER_MINUTE;
/**
 * When a member asks once more for a map that has not come: after a copy at the cap had time to come
 * down at the slowest rate the patience allows. A relay that serves every ask may already be sending
 * the first ask a copy, and it sends one for each ask while the last still downloads, so a member never
 * has more than two asks out that could each bring a copy; two copies are what the relay's send limit
 * holds for one member. Asks a refusal answered brought nothing and do not count.
 */
const TIMED_RE_ASK_MS = MAP_DELIVERY_PATIENCE_MS / 2;

/** The creator's own copy of the room's map has a file that is damaged or missing, so the room sends
 *  the map without its files. */
export class MapFilesDamagedError extends Error {
  constructor(problem: string) {
    super(`The room's map ${problem}; it goes without its files`);
    this.name = 'MapFilesDamagedError';
  }
}

/** Films of the room's map that do not reach a member, while the game starts all the same: the
 *  creator's copy of one is damaged or missing, they find no room within the relay limit, or this
 *  member's copy came without them. */
export class MapFilmsLeftOutError extends Error {
  constructor(readonly reason: 'damaged' | 'tooLarge' | 'notReceived') {
    super(`Films of the room's map stay behind: ${reason}`);
    this.name = 'MapFilmsLeftOutError';
  }
}

/** What the creator hears of the files its upload left behind: a damaged file but a film leaves them
 *  all, which says enough; else a damaged film before films too large to travel. Films that stay behind
 *  with every other file, all of them past the limit together, are not too large themselves. */
function leftOutError({ leftOut, filmsLeftOut }: LeftOut): Error | null {
  if (leftOut?.kind === 'damaged') return new MapFilesDamagedError(leftOut.problem);
  if (filmsLeftOut.some((film) => film.reason === 'damaged')) return new MapFilmsLeftOutError('damaged');
  return filmsLeftOut.some((film) => film.reason === 'tooLarge')
    ? new MapFilmsLeftOutError('tooLarge')
    : null;
}

/** The room's creator sent no map within `MAP_DELIVERY_PATIENCE_MS` of this member's first ask. */
export class MapNotDeliveredError extends Error {
  constructor() {
    super(`The room's map did not arrive within ${MAP_DELIVERY_PATIENCE_MINUTES} minutes`);
    this.name = 'MapNotDeliveredError';
  }
}

export interface RoomMapTransferOptions {
  readonly client: { readonly nick: string; sendBlob(upload: Upload): void; requestMap(): void };
  readonly onVerified: (documents: VerifiedMapDocuments | null) => void;
  readonly onError: (error: Error) => void;
  readonly fetchImpl?: ContentFetch;
  readonly cacheRead?: typeof loadPersistedMap;
  readonly cacheWrite?: typeof persistVerifiedMap;
  /** Where a map's files load from: an installed catalogue map's store, else the given transport. */
  readonly mapFetch?: typeof mapFetch;
  readonly findSource?: typeof findMapSource;
  /** Fetches the room's announced catalogue map from the catalogue server. */
  readonly catalogInstall?: typeof installAnnouncedCatalogMap;
  readonly verifyNotice?: MapVerifyNotice;
  /** Writes the envelope the creator uploads; on the calling thread when absent. */
  readonly envelopes?: EnvelopeWriter;
}

/** Retains one room's validated documents until handover; asynchronous loads cannot outlive that room. */
export function createRoomMapTransfer(options: RoomMapTransferOptions) {
  let room: RoomView | null = null;
  let prepared: VerifiedMapDocuments | null = null;
  let roomPrepared: VerifiedMapDocuments | null = null;
  let identity = '';
  let generation = 0;
  let abort: AbortController | undefined;
  let documents: VerifiedMapDocuments | null = null;
  let origin: MapProvenance | undefined;
  let locallyListed = false;
  let loaded = false;
  let loading = false;
  /** The generation whose delivered blob is still decoding, so a retry's second copy is ignored. */
  let decodingGeneration: number | null = null;
  let cacheFingerprint: string | null = null;
  let requested = false;
  /** The asks a member still has to make for a missing map: the one timed re-ask, the give-up, and a
   *  re-ask after a refusal. */
  const askTimers = new Set<ReturnType<typeof setTimeout>>();
  /** Whether this load's documents went to the relay: the creator's one upload of the map, which the
   *  relay keeps and serves every member who asks. */
  let uploaded = false;
  /** This load's upload failed and its error was told: only the next ask tries it again, not the room
   *  views that arrive with every ping. */
  let uploadFailed = false;
  /** The first member who asked for the map before this load's documents went up. */
  let asker: string | null = null;
  /** What the creator uploaded in this room: the map's fingerprint, and whether no file of its copy
   *  was left behind damaged. It outlives a load, so „Sprawdź pliki ponownie” sends no second copy the
   *  relay already keeps unless a repaired file could now go with it. */
  let sent: { readonly roomId: string; readonly fingerprint: string; readonly undamaged: boolean } | null =
    null;
  /** The relay refused a copy for a member who had left: from then on the creator deposits, which the
   *  relay cannot refuse, so a member who joins, asks and leaves again costs it no further upload. */
  let depositOnly = false;
  /** Whether the room's map is in the page's own maps index. */
  let shipped = false;
  let disposed = false;
  const fetchImpl = options.fetchImpl ?? contentFetch;
  const verifyNotice = options.verifyNotice ?? SILENT_VERIFY_NOTICE;
  /** Verifies under way; the notice stays up until the last one returns. */
  let verifying = 0;
  async function beginVerify(): Promise<void> {
    verifying++;
    await verifyNotice.show();
  }
  function endVerify(): void {
    if (verifying > 0 && --verifying === 0) verifyNotice.hide();
  }
  const reportError = (error: unknown) =>
    options.onError(error instanceof Error ? error : new Error(String(error)));
  /** Tells a member whose copy came from the room, now or kept from an earlier room, without films. */
  function reportMissingFilms(handle: VerifiedMapDocuments): void {
    if (missingFilms(handle).length > 0) reportError(new MapFilmsLeftOutError('notReceived'));
  }
  function expectedFingerprint(): string | null {
    return room?.members.find((member) => member.nick === room?.creator)?.compatibility?.map ?? null;
  }
  function requestMissing() {
    if (
      !loaded ||
      documents !== null ||
      requested ||
      room?.state !== 'lobby' ||
      room.creator === options.client.nick ||
      expectedFingerprint() === null
    )
      return;
    if (
      !mapDeliveryAllowed({ kind: room.settings.mapOrigin ?? 'unknown' }) ||
      (locallyListed && !mapDeliveryAllowed(origin))
    ) {
      reportError(new Error('Missing map cannot be delivered from this origin'));
      requested = true;
      return;
    }
    requested = true;
    const active = generation;
    options.client.requestMap();
    later(TIMED_RE_ASK_MS, active, () => options.client.requestMap());
    later(MAP_DELIVERY_PATIENCE_MS, active, () => reportError(new MapNotDeliveredError()));
  }
  /** Runs `step` after `wait` while load `active` still lacks the map and no copy of it is decoding. */
  function later(wait: number, active: number, step: () => void) {
    const timer = setTimeout(() => {
      askTimers.delete(timer);
      if (disposed || generation !== active || documents !== null || decodingGeneration === active) return;
      step();
    }, wait);
    askTimers.add(timer);
  }
  function stopAsking() {
    for (const timer of askTimers) clearTimeout(timer);
    askTimers.clear();
  }
  /** The relay refused an ask, so it brought no copy: one refused as too soon is made again after the
   *  cooldown; any other waits for the room to change. */
  function refusedAsk(code: string) {
    if (code === 'retryTooSoon' && requested && documents === null)
      later(TRANSFER_REQUEST_COOLDOWN_MS, generation, () => options.client.requestMap());
  }
  /**
   * The creator's one upload of this load's documents, which the relay keeps for every member who
   * asks, a returning one too. A player's own map goes up as a deposit once the lobby settles on it;
   * a map every page or the catalogue serves goes to the first member who asks. One map is in flight
   * at most, a copy the relay keeps is not sent again, and one refused for a member who left goes
   * again as a deposit, so a room costs at most two uploads.
   */
  function upload() {
    if (
      uploaded ||
      uploadFailed ||
      (shipped && asker === null) ||
      room?.state !== 'lobby' ||
      room.creator !== options.client.nick ||
      documents === null ||
      documents.fingerprint !== expectedFingerprint()
    )
      return;
    const deliveryOrigin = origin?.kind ?? persistedMapOrigin(documents);
    if (
      (locallyListed && !mapDeliveryAllowed(origin)) ||
      !isDeliverableMapOrigin(deliveryOrigin) ||
      deliveryOrigin !== room.settings.mapOrigin
    ) {
      if (asker !== null) {
        uploadFailed = true;
        reportError(new Error('Local map origin does not permit delivery'));
      }
      return;
    }
    if (asker === null && !isDepositedOrigin(deliveryOrigin)) return;
    uploaded = true;
    const roomId = room.id;
    const fingerprint = documents.fingerprint;
    if (sent?.roomId === roomId && sent.fingerprint === fingerprint && sent.undamaged) return;
    const to =
      !depositOnly && room.members.some((member) => member.nick === asker && member.connected)
        ? (asker ?? options.client.nick)
        : options.client.nick;
    const encoded = documents;
    const active = generation;
    const current = () => !disposed && generation === active;
    let undamaged = true;
    encodeMapTransfer(
      encoded,
      { kind: deliveryOrigin },
      {
        ...(options.envelopes === undefined ? {} : { envelopes: options.envelopes }),
        leftOut: (left) => {
          undamaged =
            left.leftOut?.kind !== 'damaged' && left.filmsLeftOut.every((film) => film.reason !== 'damaged');
          const error = leftOutError(left);
          if (error !== null && current()) reportError(error);
        },
      },
    ).then(
      (bytes) => {
        if (!current() || documents !== encoded || room?.state !== 'lobby') return;
        sent = { roomId, fingerprint, undamaged };
        options.client.sendBlob({ type: 'map', to, tick: null, bytes });
      },
      (error: unknown) => {
        if (!current()) return;
        uploaded = false;
        uploadFailed = true;
        reportError(error);
      },
    );
  }
  async function load() {
    const active = ++generation;
    abort?.abort();
    abort = new AbortController();
    const signal = abort.signal;
    documents = null;
    origin = undefined;
    locallyListed = false;
    loaded = false;
    requested = false;
    stopAsking();
    uploaded = false;
    uploadFailed = false;
    asker = null;
    shipped = false;
    const mapId = room?.settings.world.kind === 'map' ? room.settings.world.mapId : null;
    if (mapId === null) return;
    loading = true;
    const transport: ContentFetch = (input, init) => fetchImpl(input, { ...init, signal });
    try {
      const files = await (options.mapFetch ?? mapFetch)(mapId, transport);
      const [handle, response] = await Promise.all([
        roomPrepared?.mapId === mapId ? roomPrepared : loadVerifiedMapDocuments(mapId, files),
        transport(MAPS_INDEX_URL),
      ]);
      if (!response.ok && response.status !== 404)
        throw new Error(`Cannot read map provenance: HTTP ${response.status}`);
      const index = response.ok ? parseMapsIndex(await response.json()) : [];
      if (disposed || generation !== active) return;
      const matches = index.filter((item) => item.id.toLowerCase() === mapId.toLowerCase());
      const entry = matches.find((item) => !mapDeliveryAllowed(item.provenance)) ?? matches[0];
      origin = entry?.provenance;
      locallyListed = entry !== undefined;
      shipped = locallyListed;
      if (!locallyListed) {
        const installed = await (options.findSource ?? findMapSource)(mapId);
        if (disposed || generation !== active) return;
        if (
          installed !== null &&
          (installed?.catalog !== undefined || installed?.local !== undefined) &&
          !installed.stale
        ) {
          origin = installed.entry.provenance;
          locallyListed = true;
        }
      }
      let resolved = handle;
      const fingerprint = expectedFingerprint();
      const allowedOrigin = room?.settings.mapOrigin;
      cacheFingerprint = fingerprint;
      // The creator's own report is what everyone else compares against, so it reads the cache by
      // origin alone; a member needs the creator's fingerprint to accept a cached copy.
      const creator = room?.creator === options.client.nick;
      if (
        resolved === null &&
        (creator || fingerprint !== null) &&
        allowedOrigin !== undefined &&
        (!locallyListed || mapDeliveryAllowed(origin))
      ) {
        const cached = await (options.cacheRead ?? loadPersistedMap)(mapId, {
          ...(fingerprint === null ? {} : { fingerprint }),
          origin: allowedOrigin,
        });
        if (disposed || generation !== active) return;
        if (fingerprint !== expectedFingerprint()) {
          void load();
          return;
        }
        resolved = cached?.handle ?? null;
      }
      const announced = room?.settings.catalogMap;
      if (resolved === null && !creator && announced?.mapId === mapId) {
        let downloaded = false;
        const beforeVerify = async (): Promise<void> => {
          if (downloaded) return;
          downloaded = true;
          await beginVerify();
        };
        try {
          resolved = await (options.catalogInstall ?? installAnnouncedCatalogMap)(announced, {
            ...(abort === undefined ? {} : { signal: abort.signal }),
            beforeVerify,
          });
        } catch (error) {
          // The relay delivery below stays the fallback when the catalogue server cannot help.
          diag.warn('content', 'catalogue server could not deliver the room map', { error: String(error) });
        } finally {
          if (downloaded) endVerify();
        }
        if (disposed || generation !== active) return;
      }
      documents = resolved;
      loaded = true;
      if (!creator && resolved !== null) reportMissingFilms(resolved);
      options.onVerified(resolved);
      requestMissing();
      upload();
    } catch (error) {
      if (!disposed && generation === active) {
        abort?.abort();
        reportError(error);
      }
    } finally {
      if (generation === active) loading = false;
    }
  }
  return {
    prepare(handle: VerifiedMapDocuments) {
      if (!disposed) {
        readVerifiedMapDocuments(handle);
        prepared = handle;
      }
    },
    observe(next: RoomView | null) {
      if (disposed) return;
      room = next;
      if (next === null) {
        // Leaving keeps the identity and the documents prepared for it: a reconnect re-enters the
        // same room before any compatibility report exists to look the map up by. The relay keeps no copy
        // of a member who left, so what was sent is forgotten.
        stopAsking();
        sent = null;
        depositOnly = false;
        generation++;
        abort?.abort();
        documents = null;
        loaded = false;
        loading = false;
        return;
      }
      const key = `${next.id}:${next.creator}:${JSON.stringify(next.settings.world)}:${next.settings.initialSave?.fingerprint ?? ''}:${next.settings.mapOrigin ?? ''}:${next.settings.catalogMap?.fingerprint ?? ''}`;
      if (key !== identity) {
        identity = key;
        roomPrepared = prepared;
        prepared = null;
        // The relay drops the kept map when a room replaces its world, so the new map goes up again.
        sent = null;
        depositOnly = false;
        stopAsking();
        generation++;
        abort?.abort();
        documents = null;
        loaded = false;
        void load();
      } else if (!loaded && !loading) {
        void load();
      } else if (loaded && documents === null && cacheFingerprint !== expectedFingerprint()) {
        void load();
      } else {
        requestMissing();
        upload();
      }
    },
    observeBlob(message: ServerMessage) {
      if (disposed || room?.state !== 'lobby') return;
      try {
        if (message.kind === 'mapRequest') {
          if (room.creator !== options.client.nick) return;
          asker ??= message.from;
          uploadFailed = false;
          upload();
          return;
        }
        if (message.kind === 'rejected') {
          if (message.of === 'requestMap') refusedAsk(message.reason.code);
          // The member the creator's copy was addressed to left before it arrived: the relay kept
          // nothing, so the copy goes up again at once, as a deposit.
          if (message.of === 'blob' && message.reason.code === 'noRecipient') {
            uploaded = false;
            sent = null;
            depositOnly = true;
            upload();
          }
          return;
        }
        if (message.kind !== 'blob' || message.type !== 'map') return;
        // A retry can leave two responses in flight; the already verified documents remain authoritative.
        if (documents !== null || decodingGeneration === generation || !loaded || !requested) return;
        if (message.from !== room.creator || message.tick !== null || room.settings.world.kind !== 'map')
          throw new Error('Unexpected map delivery');
        const fingerprint = expectedFingerprint();
        const allowedOrigin = room.settings.mapOrigin;
        if (
          fingerprint === null ||
          allowedOrigin === undefined ||
          (locallyListed && !mapDeliveryAllowed(origin))
        )
          throw new Error('Map delivery is not authorized');
        const active = generation;
        const current = () => !disposed && generation === active;
        decodingGeneration = active;
        stopAsking();
        const mapId = room.settings.world.mapId;
        void (async () => {
          await beginVerify();
          try {
            return await decodeMapTransfer(message.bytes, {
              mapId,
              fingerprint,
              provenance: { kind: allowedOrigin },
            });
          } finally {
            endVerify();
          }
        })()
          .then(async (handle) => {
            if (!current() || documents !== null) return;
            documents = handle;
            await (options.cacheWrite ?? persistVerifiedMap)(handle, allowedOrigin, message.bytes);
            if (!current() || documents !== handle) return;
            reportMissingFilms(handle);
            options.onVerified(handle);
          })
          .catch((error: unknown) => {
            if (current()) reportError(error);
          })
          .finally(() => {
            if (decodingGeneration === active) decodingGeneration = null;
          });
      } catch (error) {
        reportError(error);
      }
    },
    retry() {
      if (!disposed && room !== null) void load();
    },
    verified() {
      return documents;
    },
    dispose() {
      disposed = true;
      generation++;
      abort?.abort();
      stopAsking();
      room = null;
      documents = null;
      prepared = null;
      roomPrepared = null;
    },
  };
}
