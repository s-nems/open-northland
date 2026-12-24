import { requireServedContent } from '@open-northland/content/map/loader';
import { MapRefusedError, refusalNamingOf } from '@open-northland/content/map/refusal-text';
import { findMapSource } from '@open-northland/content/map-source/index';
import {
  loadPersistedMap,
  loadVerifiedMapDocuments,
  lowerVerifiedMapScript,
  readVerifiedMapDocuments,
  roomCopyRefusal,
  type VerifiedMapDocuments,
} from '@open-northland/content/transfer/index';
import { mapLobbySlots } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import type { SessionRules } from '@open-northland/lockstep';
import { prepareInitialSave } from '@open-northland/net-client';
import type { RoomSeatSetup, RoomSettings } from '@open-northland/net-protocol';
import { assertMultiplayerMap } from '@open-northland/world/game/map/multiplayer';
import { roomMapOptions } from '@open-northland/world/game/match/map-options';
import { withMapOreYield } from '@open-northland/world/game/match/session-rules';
import {
  DEFAULT_SESSION_SPEED,
  drawSessionSeed,
  mapSession,
} from '@open-northland/world/game/match/session-url';
import { authoredSeatSetup, SAVED_COMPUTER_DIFFICULTY } from '../lobby/roster-state.js';
import { announcedMapVersion } from './model.js';
import { type PreparedNetworkSave, type RoomSave, readNetworkSave, validateNetworkSave } from './save.js';
import { restoreSavedSeats, savedMapOptions, savedMapWorld, savedRoster } from './saved-roster.js';

/** What a room plays: a map from its start, a mode being a map of its own, or a saved game. */
export type RoomGame =
  | { readonly kind: 'map'; readonly mapId: string }
  | { readonly kind: 'save'; readonly save: RoomSave };

/** A game's files read and checked, ready for a room to be created with or changed to. */
export interface PreparedRoomGame {
  readonly seats: readonly RoomSeatSetup[];
  readonly initial: PreparedNetworkSave | null;
  readonly handle: VerifiedMapDocuments;
  /** The settings of a room playing it. `rules` are the creator's, the ore richness at the map's own where
   *  they name none; a saved game keeps the ones it was saved with. */
  settings(name: string, rules: SessionRules): RoomSettings;
}

/** `verified` are the map's files where the caller has them checked already; they load again without. */
export async function prepareRoomGame(
  game: RoomGame,
  params: URLSearchParams,
  verified: VerifiedMapDocuments | null = null,
): Promise<PreparedRoomGame> {
  const save = game.kind === 'save' ? await readNetworkSave(game.save) : null;
  const mapId = game.kind === 'map' ? game.mapId : save?.header.mapId;
  if (!mapId) throw new Error('Missing map');
  const source = await findMapSource(mapId);
  const playable = source !== null && !source.stale ? source : null;
  const local =
    verified ??
    (await loadVerifiedMapDocuments(mapId, playable?.fetch).catch((error: unknown) => {
      // A file cut short or overwritten is no JSON, and the parser's own words help no player.
      throw error instanceof SyntaxError ? new Error(messages().refusedMap.reasons.damaged) : error;
    }));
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
    throw new Error(messages().net.roomNoSeats);
  // A single-player save names its seats in its entry search; its world already plays their tribes.
  const savedSeats = new Map(
    save?.header.entry == null
      ? []
      : mapSession(new URLSearchParams(save.header.entry), players).seats.map((seat) => [seat.player, seat]),
  );
  const authoredSeats: RoomSeatSetup[] = players.map((slot) => {
    const authored = authoredSeatSetup(slot);
    if (save === null) return authored;
    const saved = savedSeats.get(slot.player);
    return {
      ...authored,
      color: saved?.color ?? authored.color,
      ...(saved?.tribe === undefined ? {} : { tribe: saved.tribe }),
      // A save's computer seats play the level its entry names, and `setAiControl`'s hard where it names none.
      ...(authored.difficulty === undefined
        ? {}
        : { difficulty: saved?.difficulty ?? SAVED_COMPUTER_DIFFICULTY }),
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
  const savedRules = save === null ? null : await validateNetworkSave(save, handle);
  // The saving client's fog memory is its own seat's alone: every member would download it for nothing.
  const initial: PreparedNetworkSave | null =
    save === null ? null : await prepareInitialSave({ ...save, presentation: null });
  const origin = metadata?.provenance?.kind ?? cached?.origin;
  const catalog = playable?.catalog;
  const version = announcedMapVersion(readVerifiedMapDocuments(handle).meta);
  const settings: Omit<RoomSettings, 'name' | 'rules'> = {
    world,
    seed: save?.header.seed ?? drawSessionSeed(),
    ...(save === null ? roomMapOptions(script, params) : savedMapOptions(save)),
    speed: savedSession?.descriptor.speed ?? DEFAULT_SESSION_SPEED,
    kickedSeatMode: 'idle',
    // An installed catalogue map is announced by reference, so members fetch it from the catalogue.
    ...(catalog !== undefined && local !== null
      ? {
          mapOrigin: 'catalog' as const,
          catalogMap: {
            entryId: catalog.entryId,
            mapId,
            // The catalogue lists the conversion by its rules fingerprint, which the record keeps.
            fingerprint: catalog.fingerprint,
            irVersion: catalog.irVersion,
          },
        }
      : // A catalogue map known only from a relay delivery has no entry to announce.
        origin === 'mod' || origin === 'user'
        ? { mapOrigin: origin }
        : {}),
    ...(version === undefined ? {} : { mapVersion: version }),
    ...(initial === null ? {} : { initialSave: initial.identity }),
  };
  return {
    seats,
    initial,
    handle,
    settings: (name, rules) => ({
      ...settings,
      name,
      rules: savedRules ?? withMapOreYield(rules, metadata?.roomDefaults),
    }),
  };
}
