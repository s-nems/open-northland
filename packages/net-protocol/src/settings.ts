import type { SessionRules } from '@open-northland/lockstep';
import type { LobbySettings, RoomCreationField, RoomSettings } from './messages.js';
import { keysOf } from './untrusted.js';

// Every field is listed, so a setting added to either type fails to compile until it is compared.
const LOBBY_FIELDS = keysOf<Exclude<keyof LobbySettings, 'rules'>>({
  name: true,
  seed: true,
  speed: true,
  kickedSeatMode: true,
});
export const ROOM_CREATION_FIELDS = keysOf<RoomCreationField>({
  world: true,
  initialSave: true,
  mapOrigin: true,
  catalogMap: true,
  mapVersion: true,
});
const CREATION_FIELD_SET: ReadonlySet<string> = new Set(ROOM_CREATION_FIELDS);
const RULE_FIELDS = keysOf<keyof SessionRules>({
  fog: true,
  progression: true,
  needs: true,
  weather: true,
  dayNight: true,
  alliedVision: true,
  peace: true,
  storageCapacity: true,
  basicYield: true,
  oreYield: true,
  papers: true,
  aiDamage: true,
  playerDamage: true,
  buildingCost: true,
  buildingHitpoints: true,
  aiHitpoints: true,
  playerHitpoints: true,
  needsRate: true,
  workSlowdown: true,
  populationLimit: true,
  learningSlowdown: true,
  productionCost: true,
  childFood: true,
  childGrowth: true,
  aiLoot: true,
  playerLoot: true,
});

export function sameSessionRules(a: SessionRules, b: SessionRules): boolean {
  return RULE_FIELDS.every((field) => a[field] === b[field]);
}

export function sameLobbySettings(a: LobbySettings, b: LobbySettings): boolean {
  return LOBBY_FIELDS.every((field) => a[field] === b[field]) && sameSessionRules(a.rules, b.rules);
}

/** The part of a room's settings its creator may replace with `setSettings`. */
export function lobbySettingsOf(settings: RoomSettings): LobbySettings {
  return Object.fromEntries(
    Object.entries(settings).filter(([field]) => !CREATION_FIELD_SET.has(field)),
  ) as LobbySettings;
}
