import {
  type DayNightMode,
  type MapOptionChoices,
  parseSavedSessionMetadata,
  type ResourceYieldFactor,
  type SessionSeat,
  type SessionWorld,
  type WeatherMode,
} from '@open-northland/lockstep';
import type { RoomSeatSetup } from '@open-northland/net-protocol';
import type { SaveGame } from '@open-northland/sim';
import { mapOptionsParam } from '@open-northland/world/game/match/map-options';
import {
  dayNightModeParam,
  type ResourceYieldRule,
  resourceYieldParam,
  weatherModeParam,
} from '@open-northland/world/game/match/session-rules';
import { mapSession, type SessionRosterSlot } from '@open-northland/world/game/match/session-url';
import { SAVED_COMPUTER_DIFFICULTY } from '../lobby/roster-state.js';

export function savedRoster(save: SaveGame) {
  const saved = parseSavedSessionMetadata(save.header.session);
  if (saved !== null) {
    const { world, seed } = saved.descriptor;
    if (world.kind !== 'map' || world.mapId !== save.header.mapId || seed !== save.header.seed)
      throw new Error('Saved session does not match its world');
  }
  return saved;
}

/** The map world a save was played on: a relayed save's descriptor, else the save's own map. */
export function savedMapWorld(save: SaveGame, mapId: string): SessionWorld {
  const saved = savedRoster(save);
  if (saved !== null) return saved.descriptor.world;
  return { kind: 'map', mapId };
}

/** The seats a save was played with: a relayed save's descriptor, else its single-player launch search.
 *  A chosen nation rewrites the map's missions, so a restore seats the script by these. */
export function savedSessionSeats(
  save: SaveGame,
  roster: readonly SessionRosterSlot[],
): readonly SessionSeat[] {
  const saved = savedRoster(save);
  if (saved !== null) return saved.descriptor.seats;
  return mapSession(new URLSearchParams(save.header.entry ?? ''), roster).seats;
}

/** What was picked of the map's options when the save's game began, read as {@link savedWeatherMode}
 *  reads the weather; the save's counters hold their own values. */
export function savedMapOptions(save: SaveGame): { readonly options?: MapOptionChoices } {
  const saved = savedRoster(save);
  const options =
    saved === null ? mapOptionsParam(new URLSearchParams(save.header.entry ?? '')) : saved.descriptor.options;
  return options === undefined ? {} : { options };
}

/** The weather a save was played under: a relayed save's descriptor, else a single-player launch search. */
export function savedWeatherMode(save: SaveGame): WeatherMode | null {
  const saved = savedRoster(save);
  if (saved !== null) return saved.descriptor.rules.weather;
  return save.header.entry === null ? null : weatherModeParam(new URLSearchParams(save.header.entry));
}

/** The day and night mode a save was played under, read as {@link savedWeatherMode} reads the weather. */
export function savedDayNightMode(save: SaveGame): DayNightMode | null {
  const saved = savedRoster(save);
  if (saved !== null) return saved.descriptor.rules.dayNight;
  return save.header.entry === null ? null : dayNightModeParam(new URLSearchParams(save.header.entry));
}

/** A resource richness a save's world was built under, read as {@link savedWeatherMode} reads the weather;
 *  the restored world already holds its stock, so only the room shows it. */
export function savedResourceYield(save: SaveGame, rule: ResourceYieldRule): ResourceYieldFactor | null {
  const saved = savedRoster(save);
  if (saved !== null) return saved.descriptor.rules[rule];
  return save.header.entry === null ? null : resourceYieldParam(new URLSearchParams(save.header.entry), rule);
}

export function restoreSavedSeats(
  save: SaveGame,
  authored: readonly RoomSeatSetup[],
  singlePlayerSeats?: readonly SessionSeat[],
): RoomSeatSetup[] {
  const saved = savedRoster(save);
  const seats = saved?.descriptor.seats ?? singlePlayerSeats;
  if (seats === undefined) return [...authored];
  const players = new Set(authored.map((seat) => seat.player));
  if (seats.length !== players.size || seats.some((seat) => !players.has(seat.player)))
    throw new Error('Saved roster does not match its map');
  const byPlayer = new Map(authored.map((seat) => [seat.player, seat]));
  return seats.map(({ player, color, mode, tribe, difficulty }) => {
    const map = byPlayer.get(player);
    const offered = map?.offers ?? [];
    // A person's seat stands idle once vacated; where the map bars idling the computer plays it if the map
    // offers that. The saved world is built, so it never leaves the match.
    const personGone = offered.includes('idle') || !offered.includes('computer') ? 'idle' : 'computer';
    const vacant = mode === 'human' ? personGone : mode;
    if ((vacant === 'map-ai') !== offered.includes('map-ai'))
      throw new Error('Saved map AI seat does not match its authored reservation');
    return {
      player,
      color,
      mode: vacant,
      claimable: map?.claimable === true,
      // A seat the save left off the map keeps saying so; the room refuses a new `absent` either way.
      offers: offered.includes(vacant) ? offered : [...offered, vacant],
      // The saved world already plays its tribes, so the room starts from them and keeps them.
      ...(map?.authoredTribe === undefined ? {} : { authoredTribe: map.authoredTribe }),
      ...(map?.authoredTribe === undefined || tribe === undefined ? {} : { tribe }),
      ...(map?.difficulty === undefined ? {} : { difficulty: difficulty ?? SAVED_COMPUTER_DIFFICULTY }),
    };
  });
}
