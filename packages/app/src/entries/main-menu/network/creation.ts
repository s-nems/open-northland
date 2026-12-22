import { requireServedContent } from '@open-northland/content/map/loader';
import { MapRefusedError, refusalNamingOf } from '@open-northland/content/map/refusal-text';
import { findMapSource } from '@open-northland/content/map-source/index';
import {
  loadPersistedMap,
  loadVerifiedMapDocuments,
  lowerVerifiedMapScript,
  readVerifiedMapDocuments,
  roomCopyRefusal,
} from '@open-northland/content/transfer/index';
import { mapLobbySlots } from '@open-northland/data';
import type { ComputerDifficulty, SessionSeat } from '@open-northland/lockstep';
import { prepareInitialSave } from '@open-northland/net-client';
import type { RoomSeatSetup, RoomSettings } from '@open-northland/net-protocol';
import { assertMultiplayerMap } from '@open-northland/world/game/map/multiplayer';
import { roomMapOptions } from '@open-northland/world/game/match/map-options';
import { ROOM_ALLIED_VISION, withMapOreYield } from '@open-northland/world/game/match/session-rules';
import {
  DEFAULT_SESSION_SPEED,
  drawSessionSeed,
  mapSession,
} from '@open-northland/world/game/match/session-url';
import { initialLobbyOptions, lobbyRules } from '../lobby/model.js';
import {
  authoredVacantMode,
  type MapPlayerSlot,
  offersDifficulty,
  SAVED_COMPUTER_DIFFICULTY,
  startingDifficulty,
  vacantOffers,
} from '../lobby/roster-state.js';
import type { CreateChoice } from './create-card.js';
import { announcedMapVersion } from './model.js';
import { type PreparedNetworkSave, readNetworkSave, validateNetworkSave } from './save.js';
import { restoreSavedSeats, savedMapOptions, savedMapWorld, savedRoster } from './saved-roster.js';

/** What both creating a room and changing its map need: the verified map, its seats and its save. */
async function loadRoomChoice(choice: CreateChoice) {
  const save = choice.kind === 'save' ? await readNetworkSave(choice.bytes) : null;
  const mapId = choice.kind === 'map' ? choice.mapId : save?.header.mapId;
  if (!mapId) throw new Error('Missing map');
  const source = await findMapSource(mapId);
  const playable = source !== null && !source.stale ? source : null;
  const local = await loadVerifiedMapDocuments(mapId, playable?.fetch);
  const cached = local === null ? await loadPersistedMap(mapId) : null;
  const handle = local ?? cached?.handle ?? null;
  if (handle === null) throw new Error('Missing map');
  const world = save === null ? ({ kind: 'map', mapId } as const) : savedMapWorld(save, mapId);
  const { ir, names } = await requireServedContent();
  // Every member checks the room's copy the same way and would refuse it.
  const refused = roomCopyRefusal(handle, names);
  if (refused !== null) throw new MapRefusedError(refused, refusalNamingOf(source));
  const script = lowerVerifiedMapScript(handle, ir)?.script ?? null;
  assertMultiplayerMap(script);
  const metadata = playable?.entry;
  const players = script === null ? [] : mapLobbySlots(script);
  if (!players?.some((slot) => slot.claimable && !slot.hidden) || !script?.players.length)
    throw new Error('This map has no playable seats');
  // A single-player save names its seats in its entry search; its world already plays their tribes.
  const savedSeats = new Map(
    save?.header.entry == null
      ? []
      : mapSession(new URLSearchParams(save.header.entry), players).seats.map((seat) => [seat.player, seat]),
  );
  // A save's computer seats play the level its entry names, and `setAiControl`'s hard where it names none.
  const startLevel = (saved: SessionSeat | undefined, listed: MapPlayerSlot): ComputerDifficulty =>
    saved?.difficulty ?? (save === null ? startingDifficulty(listed) : SAVED_COMPUTER_DIFFICULTY);
  const authoredSeats: RoomSeatSetup[] = players.map((slot) => {
    const saved = savedSeats.get(slot.player);
    return {
      player: slot.player,
      color: saved?.color ?? slot.colorId,
      mode: authoredVacantMode(slot),
      offers: vacantOffers(slot),
      claimable: slot.claimable && !slot.hidden,
      authoredTribe: slot.tribeId,
      ...(saved?.tribe === undefined ? {} : { tribe: saved.tribe }),
      ...(!offersDifficulty(slot) ? {} : { difficulty: startLevel(saved, slot) }),
    };
  });
  const seats =
    save === null
      ? authoredSeats
      : restoreSavedSeats(
          save,
          authoredSeats,
          save.header.entry === null ? undefined : [...savedSeats.values()],
        );
  const savedSession = save === null ? null : savedRoster(save);
  // The saving client's fog memory is its own seat's alone: every member would download it for nothing.
  const initial: PreparedNetworkSave | null =
    save === null ? null : await prepareInitialSave({ ...save, presentation: null });
  const origin = metadata?.provenance?.kind ?? cached?.origin;
  const catalog = playable?.catalog;
  const version = announcedMapVersion(readVerifiedMapDocuments(handle).meta);
  return {
    save,
    mapId,
    world,
    handle,
    script,
    metadata,
    seats,
    savedSession,
    initial,
    origin,
    catalog,
    version,
    local,
  };
}

type LoadedChoice = Awaited<ReturnType<typeof loadRoomChoice>>;

/** How members without the map fetch it: an installed catalogue map by reference, else its origin. */
function mapDeliveryOf(base: LoadedChoice): Pick<RoomSettings, 'mapOrigin' | 'catalogMap'> {
  return base.catalog !== undefined && base.local !== null
    ? {
        mapOrigin: 'catalog' as const,
        catalogMap: {
          entryId: base.catalog.entryId,
          mapId: base.mapId,
          // The catalogue lists the conversion by its rules fingerprint, which the record keeps.
          fingerprint: base.catalog.fingerprint,
          irVersion: base.catalog.irVersion,
        },
      }
    : // A catalogue map known only from a relay delivery has no entry to announce.
      base.origin === 'mod' || base.origin === 'user'
      ? { mapOrigin: base.origin }
      : {};
}

export async function prepareRoomCreation(choice: CreateChoice, params: URLSearchParams) {
  const base = await loadRoomChoice(choice);
  const { save, handle, script, metadata, seats, savedSession, initial, version } = base;
  const rules =
    save === null
      ? withMapOreYield(lobbyRules(initialLobbyOptions(params, ROOM_ALLIED_VISION)), metadata?.roomDefaults)
      : await validateNetworkSave(save, handle);
  const settings: RoomSettings = {
    name: choice.name,
    world: base.world,
    seed: save?.header.seed ?? drawSessionSeed(),
    rules,
    ...(save === null ? roomMapOptions(script, params) : savedMapOptions(save)),
    speed: savedSession?.descriptor.speed ?? DEFAULT_SESSION_SPEED,
    kickedSeatMode: 'idle',
    ...mapDeliveryOf(base),
    ...(version === undefined ? {} : { mapVersion: version }),
    ...(initial === null ? {} : { initialSave: initial.identity }),
  };
  return { settings, seats, initial, handle };
}

/** A creator's replacement of the room's map or save in the lobby; room-level settings stay unless a
 *  save brings its own rules, seed and speed. */
export async function prepareRoomMapChange(choice: CreateChoice, current: RoomSettings) {
  const base = await loadRoomChoice(choice);
  const { save, handle, script, metadata, seats, savedSession, initial, version } = base;
  const rules =
    save === null
      ? withMapOreYield(current.rules, metadata?.roomDefaults)
      : await validateNetworkSave(save, handle);
  const settings: RoomSettings = {
    name: current.name,
    world: base.world,
    seed: save?.header.seed ?? current.seed,
    rules,
    ...(save === null ? roomMapOptions(script, new URLSearchParams()) : savedMapOptions(save)),
    speed: savedSession?.descriptor.speed ?? current.speed,
    kickedSeatMode: current.kickedSeatMode ?? 'idle',
    ...mapDeliveryOf(base),
    ...(version === undefined ? {} : { mapVersion: version }),
    ...(initial === null ? {} : { initialSave: initial.identity }),
  };
  return { settings, seats, initial, handle };
}
