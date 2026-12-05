import type { AtomicEvent } from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { SWING_CLASSES, type SwingClass, soldierSwingClip } from './combat.js';

/**
 * The sandbox clips' authored sound cues, transcribed from `DataCnmd/atomicanimations12/atomicanimations.ini`.
 * The sim plays a settler's action sound off its animation's `event <at> 34 <id>` rows, so a sandbox clip
 * without them works in silence.
 */

/**
 * The `soundfx.cif` `SoundFXStatic` `logicSoundType` ids the cues below name. `STONE_STRIKE` and
 * `IRON_STRIKE` resolve to no group in the mod's bank, so those two swings work silently here exactly as
 * they do on a real map.
 */
const SOUND = {
  HAMMER_WOOD: 1,
  HAMMER_SIGN: 2,
  STONE_STRIKE: 3,
  STONE_ORE: 5,
  IRON_STRIKE: 6,
  SHOVEL_CLAY: 7,
  SHOVEL_CLAY_2: 8,
  WOODCUTTER_AXE: 9,
  FARMER_SCYTHE: 12,
  WATERING_CAN: 13,
  SOCIALTALK_MALE: 61,
  SOCIALTALK_FEMALE: 62,
  WEAPON_SPEAR: 67,
  WEAPON_BOW_SHORT: 73,
  WEAPON_BOW_SHORT_ARROW: 74,
  WEAPON_BOW_LONG: 75,
  WEAPON_BOW_LONG_ARROW: 76,
  WEAPON_SWORD_SHORT: 81,
  WEAPON_SWORD_LONG: 85,
  WEAPON_FIST: 92,
} as const;

/** One authored cue: frame `at` of a clip `of` ticks long, naming the `SOUND` group id to play. The source
 *  length travels with the frame because several sandbox clips run at their own tick count. */
interface AuthoredSoundCue {
  readonly at: number;
  readonly of: number;
  readonly soundType: number;
}

/** The soldier attack cues by swing class, transcribed from the viking row named beside each. */
const SOLDIER_SWING_CUES: Readonly<Record<SwingClass, readonly AuthoredSoundCue[]>> = {
  // viking_soldier_attack_unarmed
  fist: [{ at: 5, of: 12, soundType: SOUND.WEAPON_FIST }],
  // viking_soldier_attack_spear_iron
  spear: [{ at: 16, of: 27, soundType: SOUND.WEAPON_SPEAR }],
  // viking_soldier_attack_sword_short
  sword: [{ at: 6, of: 12, soundType: SOUND.WEAPON_SWORD_SHORT }],
  // viking_soldier_attack_sword_long
  broadsword: [{ at: 14, of: 29, soundType: SOUND.WEAPON_SWORD_LONG }],
  // viking_soldier_attack_bow_short - the draw, then the arrow leaving the string
  bow: [
    { at: 6, of: 12, soundType: SOUND.WEAPON_BOW_SHORT },
    { at: 9, of: 12, soundType: SOUND.WEAPON_BOW_SHORT_ARROW },
  ],
  // viking_soldier_attack_bow_long
  bow_long: [
    { at: 15, of: 28, soundType: SOUND.WEAPON_BOW_LONG },
    { at: 20, of: 28, soundType: SOUND.WEAPON_BOW_LONG_ARROW },
  ],
};

/** The frame each other civilization's `<nation>_soldier_attack_spear_iron` row sounds its thrust on; its
 *  other soldier rows cue on the vikings' frames. */
const NATION_SPEAR_CUE_FRAMES: Readonly<Record<string, number>> = {
  frank: 11,
  byzantine: 11,
  saracen: 16,
  egypt: 11,
};

/** Every nation's soldier attack cues, by the sandbox clip name. */
function soldierSwingCues(): Record<string, readonly AuthoredSoundCue[]> {
  const cues: Record<string, readonly AuthoredSoundCue[]> = {};
  for (const swing of SWING_CLASSES) cues[soldierSwingClip(VIKING, swing)] = SOLDIER_SWING_CUES[swing];
  for (const [nation, spearAt] of Object.entries(NATION_SPEAR_CUE_FRAMES)) {
    for (const swing of SWING_CLASSES) {
      const viking = SOLDIER_SWING_CUES[swing];
      cues[soldierSwingClip(nation, swing)] =
        swing === 'spear' ? viking.map((c) => ({ ...c, at: spearAt })) : viking;
    }
  }
  return cues;
}

const VIKING = 'viking';

/**
 * The transcribed cues per sandbox animation name. A sandbox name that renames its source clip carries that
 * clip beside it; the rest transcribe the row of the same name.
 */
const SOUND_CUES: Readonly<Record<string, readonly AuthoredSoundCue[]>> = {
  viking_collector_harvest_tree: [{ at: 19, of: 30, soundType: SOUND.WOODCUTTER_AXE }],
  viking_collector_harvest_stone: [{ at: 19, of: 29, soundType: SOUND.STONE_STRIKE }],
  viking_collector_harvest_mud: [
    { at: 3, of: 23, soundType: SOUND.SHOVEL_CLAY },
    { at: 16, of: 23, soundType: SOUND.SHOVEL_CLAY_2 },
  ],
  viking_collector_harvest_iron: [{ at: 16, of: 23, soundType: SOUND.IRON_STRIKE }],
  viking_collector_harvest_gold: [{ at: 16, of: 23, soundType: SOUND.STONE_ORE }],
  viking_collector_harvest_mushroom: [{ at: 20, of: 35, soundType: SOUND.WOODCUTTER_AXE }],
  viking_farmer_harvest_wheat: [{ at: 12, of: 24, soundType: SOUND.FARMER_SCYTHE }],
  viking_farmer_cultivate: [{ at: 7, of: 29, soundType: SOUND.WATERING_CAN }],
  viking_builder_build_house: [{ at: 4, of: 15, soundType: SOUND.HAMMER_WOOD }],
  viking_scout_build_guide: [{ at: 4, of: 15, soundType: SOUND.HAMMER_SIGN }],
  viking_civilist_talk: [{ at: 0, of: 247, soundType: SOUND.SOCIALTALK_MALE }],
  viking_civilist_listen: [{ at: 135, of: 247, soundType: SOUND.SOCIALTALK_MALE }],
  viking_woman_talk: [{ at: 0, of: 100, soundType: SOUND.SOCIALTALK_FEMALE }],
  viking_woman_listen: [{ at: 22, of: 100, soundType: SOUND.SOCIALTALK_FEMALE }],
  ...soldierSwingCues(),
  viking_hunter_attack: [
    { at: 1, of: 25, soundType: SOUND.WEAPON_BOW_LONG },
    { at: 11, of: 25, soundType: SOUND.WEAPON_BOW_LONG_ARROW },
  ],
};

/** The `event <at> 34 <id>` rows a sandbox clip carries, rescaled from the authored length onto the
 *  `length` this clip actually runs; `[]` for a clip the original leaves silent. */
export function soundCueEvents(animation: string, length: number): AtomicEvent[] {
  const cues = SOUND_CUES[animation];
  if (cues === undefined) return [];
  return cues.map((c) => ({
    at: Math.round((c.at * length) / c.of),
    type: systems.ATOMIC_EVENT_TYPE_PLAY_SOUND_FX,
    value: c.soundType,
    extended: false,
  }));
}
