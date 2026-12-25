import { loadIr } from '@open-northland/content/ir/load';
import { loadLobbyCompatibility } from '@open-northland/content/lobby-identity';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { MapRefusedError } from '@open-northland/content/map/refusal-text';
import {
  createRoomMapTransfer,
  lowerVerifiedMapScript,
  type MapVerifyNotice,
  roomCopyRefusal,
  type VerifiedMapDocuments,
  type VerifiedMapListing,
  verifiedMapListing,
  workerEnvelopes,
} from '@open-northland/content/transfer/index';
import {
  type LoweredMapScript,
  type MapSeatRelation,
  type MapsIndexPlayerSlot,
  mapLobbySlots,
  mapSeatRelations,
} from '@open-northland/data';
import { parseSavedSessionMetadata, type SavedSessionMetadata } from '@open-northland/lockstep';
import type { StageRefusals } from '@open-northland/map-format';
import { type RelayClientView, verifyInitialSave } from '@open-northland/net-client';
import {
  type LobbyCompatibility,
  type RoomView,
  type ServerMessage,
  sameCompatibility,
  UNDRAWN_MAP_ID,
} from '@open-northland/net-protocol';
import { type PreparedNetworkSave, validateNetworkSave } from './save.js';

interface AssetServices {
  readonly transfer: typeof createRoomMapTransfer;
  /** `mapId` is null for a room whose map is still to be drawn. */
  readonly compatibility: (
    mapId: string | null,
    map: VerifiedMapDocuments | null,
  ) => Promise<LobbyCompatibility>;
  readonly verifySave: typeof verifyInitialSave;
  readonly validateSave: typeof validateNetworkSave;
  readonly verifyNotice: MapVerifyNotice;
  /** The content a verified map's script lowers over. */
  readonly content: typeof loadIr;
  /** What the game's loader refuses a verified map for, null for one it plays. */
  readonly refusal: (handle: VerifiedMapDocuments) => Promise<StageRefusals | null>;
}

/** What the game's loader refuses a room's copy for over the content `load` gives, null for one it
 *  plays or for content that names nothing to check against. */
function contentRefusal(load: typeof loadIr): AssetServices['refusal'] {
  return async (handle) => {
    const ir = await load();
    const names = ir === null ? null : mapContentNamesOf(ir);
    return names === null ? null : roomCopyRefusal(handle, names);
  };
}

export function roomAssets(
  client: RelayClientView,
  onError: (error: unknown) => void,
  services: Partial<AssetServices> = {},
  onChanged: () => void = () => undefined,
  /** The room's map was verified; one fetched for the room may be new to this client's map lists. */
  onMap: () => void = () => undefined,
) {
  const loadCompatibility =
    services.compatibility ?? ((mapId, map) => loadLobbyCompatibility(mapId, undefined, undefined, map));
  const loadContent = services.content ?? loadIr;
  const refusalOf = services.refusal ?? contentRefusal(loadContent);
  const verify = services.verifySave ?? verifyInitialSave;
  const validate = services.validateSave ?? validateNetworkSave;
  let room: RoomView | null = null;
  let epoch = 0;
  let revision = 0;
  let validationRevision = 0;
  let validationPending = false;
  let report: LobbyCompatibility | null = null;
  let map: VerifiedMapDocuments | null = null;
  /** The card of the verified map, for a member whose own map lists lack it. */
  let listing: VerifiedMapListing | null = null;
  /** Counts the verified maps the transfer handed over; a check that lands after a newer one is moot. */
  let verifiedTurn = 0;
  let mapSlots: readonly MapsIndexPlayerSlot[] | null = null;
  let mapRelations: readonly MapSeatRelation[] | null = null;
  let prepared: PreparedNetworkSave | null = null;
  /** The save of a room or map change the relay has not answered yet: the room's own stays until then,
   *  since the relay may refuse. */
  let staged: PreparedNetworkSave | null = null;
  let verifiedSave: PreparedNetworkSave | null = null;
  let savedRoster: SavedSessionMetadata | null = null;
  let saveRequest = false;
  let uploaded = false;
  let disposed = false;
  // The creator's envelope is written off the page's thread; the worker starts on the first upload.
  const envelopes = workerEnvelopes();
  const transfer = (services.transfer ?? createRoomMapTransfer)({
    client,
    envelopes,
    ...(services.verifyNotice === undefined ? {} : { verifyNotice: services.verifyNotice }),
    onError(error) {
      if (!disposed) onError(error);
    },
    onVerified(handle) {
      if (disposed || room?.state !== 'lobby') return;
      void accept(handle, ++verifiedTurn, epoch);
    },
  });

  /** Takes the room's verified map once the game's loader would play it; a map it refuses is said
   *  with the reason and taken as no map, so this member reports none and the room cannot start. */
  async function accept(verified: VerifiedMapDocuments | null, turn: number, mine: number): Promise<void> {
    let handle = verified;
    const current = () => !disposed && turn === verifiedTurn && mine === epoch && room?.state === 'lobby';
    try {
      const refused = handle === null ? null : await refusalOf(handle);
      if (!current()) return;
      if (refused !== null) {
        handle = null;
        onError(new MapRefusedError(refused));
      }
    } catch (error) {
      if (!current()) return;
      handle = null;
      onError(error);
    }
    map = handle;
    if (handle === null) seat(null, null);
    else void seatVerified(handle);
    invalidateValidation();
    void refresh();
    if (handle !== null) onMap();
  }

  function seat(script: LoweredMapScript | null, card: VerifiedMapListing | null): void {
    const previousSlots = mapSlots;
    const previousCard = listing;
    dropCard();
    listing = card;
    mapSlots = script === null ? null : mapLobbySlots(script);
    mapRelations = script === null ? null : mapSeatRelations(script);
    if (mapSlots !== previousSlots || listing !== previousCard) onChanged();
  }

  function dropCard(): void {
    listing?.dispose();
    listing = null;
  }

  /** The seats and the card of a verified map, once the content its script lowers over is in. */
  async function seatVerified(handle: VerifiedMapDocuments): Promise<void> {
    try {
      const ir = await loadContent();
      if (disposed || map !== handle) return;
      if (ir === null) seat(null, null);
      else seat(lowerVerifiedMapScript(handle, ir)?.script ?? null, verifiedMapListing(handle, ir));
    } catch (error) {
      if (!disposed && map === handle) onError(error);
    }
  }

  function invalidateValidation(): void {
    validationRevision++;
    validationPending = false;
    verifiedSave = null;
    if (savedRoster !== null) {
      savedRoster = null;
      if (!disposed) onChanged();
    }
  }

  async function refresh(): Promise<void> {
    const current = room;
    if (disposed || current?.settings.world.kind !== 'map') return;
    const mine = epoch;
    const task = ++revision;
    const { mapId } = current.settings.world;
    try {
      const next = await loadCompatibility(mapId === UNDRAWN_MAP_ID ? null : mapId, map);
      if (disposed || mine !== epoch || task !== revision) return;
      report = { ...next, save: verifiedSave?.identity.fingerprint ?? null };
      publish();
      void validateSave();
    } catch (error) {
      if (!disposed && mine === epoch && task === revision) onError(error);
    }
  }

  function publish(): void {
    const own = room?.members.find((member) => member.nick === client.nick)?.compatibility;
    if (!disposed && report !== null && room?.state === 'lobby' && !sameCompatibility(own ?? null, report))
      client.setCompatibility(report, room.mapRevision);
  }

  async function validateSave(): Promise<void> {
    const identity = room?.settings.initialSave;
    const handle = map;
    const initial = prepared;
    if (disposed || !identity || !handle || !initial || verifiedSave !== null || validationPending) return;
    const mine = epoch;
    const task = validationRevision;
    const active = () =>
      !disposed && mine === epoch && task === validationRevision && map === handle && prepared === initial;
    validationPending = true;
    try {
      const save = await verify(initial.bytes, identity, handle.mapId);
      if (!active()) return;
      await validate(save, handle);
      if (!active()) return;
      const metadata = parseSavedSessionMetadata(save.header.session);
      verifiedSave = initial;
      savedRoster = metadata;
      onChanged();
      if (report !== null) report = { ...report, save: identity.fingerprint };
      publish();
    } catch (error) {
      if (active()) onError(error);
    } finally {
      if (active()) validationPending = false;
    }
  }

  /** The creator uploads once; anyone else asks once per save the room takes, since the relay broadcasts
   *  the upload to every member and a refusal means it has not arrived yet. Retry asks again by hand. */
  function requestSave(): void {
    if (disposed || !room?.settings.initialSave || room.state !== 'lobby') return;
    if (
      room.creator === client.nick &&
      prepared?.identity.fingerprint === room.settings.initialSave.fingerprint
    ) {
      if (!uploaded) {
        uploaded = true;
        client.sendBlob({
          type: 'initialSave',
          to: null,
          tick: prepared.identity.tick,
          bytes: prepared.bytes,
        });
      }
    } else if (!saveRequest) {
      saveRequest = true;
      client.requestInitialSave();
    }
  }

  return {
    /** What this member is about to create a room with, or put into the one it hosts. */
    prepare(initial: PreparedNetworkSave | null, handle: VerifiedMapDocuments): void {
      if (disposed) return;
      staged = initial;
      transfer.prepare(handle);
    },
    observe(next: RoomView | null): void {
      if (disposed) return;
      if (next?.id !== room?.id || next?.mapRevision !== room?.mapRevision) {
        epoch++;
        revision++;
        report = null;
        map = null;
        dropCard();
        mapSlots = null;
        mapRelations = null;
        saveRequest = false;
        uploaded = false;
        invalidateValidation();
        const save = next?.settings.initialSave?.fingerprint;
        prepared = [staged, prepared].find((kept) => kept?.identity.fingerprint === save) ?? null;
        staged = null;
      }
      room = next;
      const undrawn = next?.settings.world.kind === 'map' && next.settings.world.mapId === UNDRAWN_MAP_ID;
      // There are no files to load before the draw, so what this member has is told right away.
      transfer.observe(undrawn ? null : next);
      if (undrawn && report === null) void refresh();
      requestSave();
      publish();
    },
    observeMessage(message: ServerMessage): void {
      if (disposed) return;
      transfer.observeBlob(message);
      if (
        message.kind === 'blob' &&
        message.type === 'initialSave' &&
        room?.state === 'lobby' &&
        room.settings.initialSave
      ) {
        if (prepared?.bytes !== message.bytes) {
          prepared = { identity: room.settings.initialSave, bytes: message.bytes };
          invalidateValidation();
        }
        void validateSave();
      }
    },
    retry(): void {
      if (disposed || room?.state !== 'lobby') return;
      revision++;
      report = null;
      saveRequest = false;
      uploaded = false;
      invalidateValidation();
      client.setCompatibility(null, room.mapRevision);
      transfer.retry();
      requestSave();
    },
    verifiedMap: () => map,
    /** The card of the verified map as its own documents describe it; null until they are in. */
    mapListing: () => listing?.item ?? null,
    mapSlots: () => mapSlots,
    mapRelations: () => mapRelations,
    initialSave: () => verifiedSave,
    savedRoster: () => savedRoster,
    dispose(): void {
      disposed = true;
      epoch++;
      revision++;
      invalidateValidation();
      transfer.dispose();
      envelopes.dispose();
      dropCard();
      room = null;
      map = null;
      mapSlots = null;
      mapRelations = null;
      prepared = null;
      staged = null;
      report = null;
    },
  };
}
