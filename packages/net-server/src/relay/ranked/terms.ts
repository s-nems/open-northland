import type { SessionRules } from '@open-northland/lockstep';
import {
  type OfficialMap,
  type OfficialSettings,
  type RelayReason,
  type RoomSettings,
  UNDRAWN_MAP_ID,
} from '@open-northland/net-protocol';
import type { OfficialHost } from '../official-host.js';

/** The sim's `FOG_MODE.CLASSIC_FOG_OF_WAR`, the fog a fresh room starts with; a test pins it. */
export const RANKED_FOG = 2;

/** The rules every ranked match plays, its peace aside: those of a fresh room, null being the standard
 *  game, but without papers. */
const RANKED_RULES: Omit<SessionRules, 'peace'> = {
  fog: RANKED_FOG,
  progression: true,
  needs: true,
  weather: null,
  dayNight: null,
  alliedVision: true,
  storageCapacity: null,
  basicYield: null,
  oreYield: null,
  papers: false,
  aiDamage: null,
  playerDamage: null,
  buildingCost: null,
  buildingHitpoints: null,
  aiHitpoints: null,
  playerHitpoints: null,
  needsRate: null,
  workSlowdown: null,
  populationLimit: null,
  learningSlowdown: null,
  productionCost: null,
  childFood: null,
  childGrowth: null,
  aiLoot: null,
  playerLoot: null,
};

/** The seed a ranked room shows until its start draws one. */
const UNDRAWN_SEED = 0;

/** The settings of a ranked room on `map`, or on none yet. */
export function rankedRoomSettings(name: string, speed: number, map: OfficialMap | null): RoomSettings {
  return {
    name,
    world: { kind: 'map', mapId: map?.mapId ?? UNDRAWN_MAP_ID },
    seed: UNDRAWN_SEED,
    rules: { ...RANKED_RULES, peace: map?.peace ?? null },
    speed,
    kickedSeatMode: 'idle',
  };
}

/** The settings a match may be prepared under at `wallMs`, or why none may. */
export function openTerms(
  host: Pick<OfficialHost, 'settings' | 'reachable'>,
  wallMs: number,
): OfficialSettings | RelayReason {
  if (!host.reachable()) return { code: 'rankedUnreachable' };
  const settings = host.settings();
  const open = settings?.accepting === true && (settings.closesAt === null || wallMs < settings.closesAt);
  return open ? settings : { code: 'rankedClosed' };
}

export function poolMap({ pool }: Pick<OfficialSettings, 'pool'>, mapId: string): OfficialMap | null {
  return pool.find((map) => map.mapId === mapId) ?? null;
}

/** The maps one player may strike, so that both together always leave one to draw. */
export function mostVetoes({ vetoes, pool }: Pick<OfficialSettings, 'vetoes' | 'pool'>): number {
  return Math.min(vetoes, Math.floor((pool.length - 1) / 2));
}

/** Whether two settings ask the same of a waiting room: all of them but when new matches stop. */
export function sameTerms(a: OfficialSettings, b: OfficialSettings): boolean {
  const terms = ({ pool, nations, vetoes, speeds }: OfficialSettings) =>
    JSON.stringify([pool, nations, vetoes, speeds]);
  return terms(a) === terms(b);
}
