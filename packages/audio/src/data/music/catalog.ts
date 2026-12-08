import type { MapMusic } from '@open-northland/data';
import { OWN_MUSIC_STEMS } from './own.js';

/**
 * Which rendered segments each map music may play. The variant sets follow the original, which
 * gives every `Theme_*` and `Mission_*` piece three mood slots and one `Attack_*` piece a single slot,
 * and repeats the `Standard` name in all three slots of a mission that authored no other segment.
 */

/** A `Theme_*` map's mood, named by the segment suffix. */
export type ThemeMood = 'friendly' | 'neutral' | 'hostile';

/** A `Mission_*` map's mood, named by the segment suffix. */
export type MissionMood = 'standard' | 'wealthy' | 'danger';

/** The stems one map code can play. Only the two mood families switch; `Attack_*` authors one segment. */
export type MusicVariants =
  | { readonly family: 'theme'; readonly stems: Readonly<Record<ThemeMood, string>> }
  | { readonly family: 'mission'; readonly stems: Readonly<Record<MissionMood, string>> }
  | { readonly family: 'attack'; readonly stem: string };

function theme(tribe: string): MusicVariants {
  const base = `theme_${tribe}`;
  return {
    family: 'theme',
    stems: { friendly: `${base}_friendly`, neutral: `${base}_neutral`, hostile: `${base}_hostile` },
  };
}

/** `'standardOnly'` collapses all three moods onto the Standard stem, the way the original
 *  repeats that one segment for a mission with no Wealthy or Danger segment. */
function mission(base: string, variants: 'all' | 'standardOnly'): MusicVariants {
  const standard = `${base}_standard`;
  return {
    family: 'mission',
    stems:
      variants === 'all'
        ? { standard, wealthy: `${base}_wealthy`, danger: `${base}_danger` }
        : { standard, wealthy: standard, danger: standard },
  };
}

/** Each map music's playable stems. */
export const MUSIC_VARIANTS: Readonly<Record<MapMusic, MusicVariants>> = {
  cultureViking: theme('viking'),
  cultureFranken: theme('franken'),
  cultureByzanz: theme('byzanz'),
  cultureArabs: theme('arabs'),
  attackViking: { family: 'attack', stem: 'attack_viking' },
  attackFranken: { family: 'attack', stem: 'attack_franken' },
  attackByzanz: { family: 'attack', stem: 'attack_byzanz' },
  attackArabs: { family: 'attack', stem: 'attack_arabs' },
  missionViking1: mission('mission_viking1', 'all'),
  missionFranken1: mission('mission_franken1', 'all'),
  missionFranken2: mission('mission_franken2', 'all'),
  missionByzanz1: mission('mission_byzanz1', 'all'),
  missionByzanz2: mission('mission_byzanz2', 'all'),
  missionByzanz3: mission('mission_byzanz3', 'all'),
  missionByzanz4: mission('mission_byzanz4', 'all'),
  missionArabs1: mission('mission_arabs1', 'all'),
  missionArabs2: mission('mission_arabs2', 'all'),
  missionArabs3: mission('mission_arabs3', 'all'),
  missionMidgard1: mission('mission_midgard1', 'standardOnly'),
  missionMidgard2: mission('mission_midgard2', 'standardOnly'),
  addonMissionArabs1: mission('mission_addon_arabs1', 'all'),
  addonMissionArabs2: mission('mission_addon_arabs2', 'all'),
  addonMissionFranken1: mission('mission_addon_franken1', 'standardOnly'),
  addonMissionFranken2: mission('mission_addon_franken2', 'all'),
  addonMissionFranken3: mission('mission_addon_franken3', 'all'),
  addonMissionNordland: mission('mission_addon_nordland', 'standardOnly'),
  addonMissionUnderworld: mission('mission_addon_underworld', 'standardOnly'),
  addonMissionAsgard: mission('mission_addon_asgard', 'standardOnly'),
  // One piece played whole, as an attack piece is; the app adds its track to the rendered ones.
  colossalBossBattle: { family: 'attack', stem: OWN_MUSIC_STEMS.colossalBossBattle },
};
