import { browserSaveStore } from '@open-northland/client-shell/runtime/save-load/store-browser';
import { buildingFootprints } from '@open-northland/content/ir/joins';
import { loadIr } from '@open-northland/content/ir/load';
import { lowerMapTerrain } from '@open-northland/content/map/ground';
import { loadRuntimeRealContent } from '@open-northland/content/real-content';
import {
  isMapId,
  lowerVerifiedMapScript,
  readVerifiedMapDocuments,
  type VerifiedMapDocuments,
} from '@open-northland/content/transfer/index';
import { mapLobbySlots } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import {
  CUSTOM_RULE_SIM_FIELDS,
  type CustomSessionRules,
  customRulesFrom,
  offersCustomRule,
  PEACE_MINUTES,
  type PeaceMinutes,
  STORAGE_CAPACITY_FACTORS,
  type StorageCapacityFactor,
} from '@open-northland/lockstep';
import { decodeTerrain } from '@open-northland/map-format';
import type { prepareInitialSave } from '@open-northland/net-client';
import {
  components,
  type SaveGame,
  type Simulation,
  savedOnOtherMapRules,
  TICKS_PER_MINUTE,
} from '@open-northland/sim';
import { assertMultiplayerMap } from '@open-northland/world/game/map/multiplayer';
import { sessionMapScript } from '@open-northland/world/game/match/seat-tribes';
import { restoreMapWorld } from '@open-northland/world/game/world/map-world';
import { decodeSaveText, type SaveBytes } from '@open-northland/world/session/save-files/codec';
import { evaluateSaveDocument } from '../../../view/runtime/save-load/evaluate.js';
import { authoredVacantMode, vacantOffers } from '../lobby/roster-state.js';
import {
  restoreSavedSeats,
  savedDayNightMode,
  savedResourceYield,
  savedSessionSeats,
  savedWeatherMode,
} from './saved-roster.js';

/** The save a room starts from: a stored one, by its slot, or a file the creator picked. */
export type RoomSave =
  | { readonly kind: 'slot'; readonly id: string }
  | { readonly kind: 'file'; readonly bytes: SaveBytes };

export async function readNetworkSave(save: RoomSave): Promise<SaveGame> {
  const bytes = save.kind === 'file' ? save.bytes : await browserSaveStore().read(save.id);
  if (bytes === null) throw new Error(messages().hud.loadErrors.missing);
  const result = evaluateSaveDocument(await decodeSaveText(bytes));
  if (!result.ok) throw new Error(messages().hud.loadErrors[result.reason]);
  const { mapId, subMapId } = result.save.header;
  // A sub-map plays in single-player alone.
  if (mapId === null || !isMapId(mapId) || subMapId !== null) throw new Error(messages().network.saveInvalid);
  return result.save;
}

export async function validateNetworkSave(save: SaveGame, handle: VerifiedMapDocuments) {
  if (save.header.mapId !== handle.mapId) throw new Error('Save belongs to another map');
  // A room plays its copy's main map, whose rules the room fingerprint covers.
  if (savedOnOtherMapRules(save.header, handle.fingerprint))
    throw new Error(messages().hud.loadErrors.mapChanged);
  const [ir, runtime] = await Promise.all([loadIr(), loadRuntimeRealContent()]);
  if (ir === null || runtime === null) throw new Error(messages().common.missingContentTitle);
  const { map } = readVerifiedMapDocuments(handle);
  const lowered = lowerVerifiedMapScript(handle, ir);
  const script = lowered?.script ?? null;
  assertMultiplayerMap(script);
  const slots = script === null ? [] : mapLobbySlots(script);
  restoreSavedSeats(
    save,
    slots.map((seat) => ({
      player: seat.player,
      color: seat.colorId,
      mode: authoredVacantMode(seat),
      offers: vacantOffers(seat),
      claimable: seat.claimable && !seat.hidden,
    })),
  );
  const seated = sessionMapScript({ seats: savedSessionSeats(save, slots) }, script, ir);
  const { sim } = restoreMapWorld(
    {
      map: lowerMapTerrain(decodeTerrain(map), ir),
      ...(lowered === null ? {} : { entities: lowered.entities }),
      ir,
      playerRoster: seated.script?.players ?? [],
      script: seated.world,
      content: { content: runtime.content, footprints: buildingFootprints(ir) },
      mapRulesFingerprint: handle.fingerprint,
    },
    save,
  );
  return {
    fog: components.fogMode(sim.world),
    progression: components.professionProgressionEnabled(sim.world),
    needs: components.needsEnabled(sim.world),
    weather: savedWeatherMode(save),
    dayNight: savedDayNightMode(save),
    alliedVision: components.alliedVisionEnabled(sim.world),
    peace: savedPeace(sim),
    storageCapacity: savedStorageCapacity(sim),
    basicYield: savedResourceYield(save, 'basicYield'),
    oreYield: savedResourceYield(save, 'oreYield'),
    papers: components.papersEnabled(sim.world),
    ...savedCustomRules(sim),
  };
}

/** The custom rules the saved world plays, so the room shows them; a rule at the standard game, or at a
 *  value no session offers, reads null. */
function savedCustomRules(sim: Simulation): CustomSessionRules {
  const held = components.customRulesOf(sim.world);
  return customRulesFrom((rule) => {
    const value = held[CUSTOM_RULE_SIM_FIELDS[rule]];
    return offersCustomRule(rule, value) ? value : null;
  });
}

/** The storage factor the saved world plays, so the room shows it; null for the content's own sizes. */
function savedStorageCapacity(sim: Simulation): StorageCapacityFactor | null {
  const factor = components.storageCapacityFactor(sim.world);
  return STORAGE_CAPACITY_FACTORS.find((known) => known === factor) ?? null;
}

/** The length of the peace the saved match opened while it still holds, so the room shows it; the
 *  restored world keeps its own deadline and never opens another. Null once it ended. */
function savedPeace(sim: Simulation): PeaceMinutes | null {
  const until = sim.peaceHoldsUntilTick();
  return PEACE_MINUTES.find((minutes) => minutes * TICKS_PER_MINUTE === until) ?? null;
}

export type PreparedNetworkSave = Awaited<ReturnType<typeof prepareInitialSave>>;
