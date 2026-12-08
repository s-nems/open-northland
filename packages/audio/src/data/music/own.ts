import type { OwnMapMusic } from '@open-northland/data';

/** The manifest stem each piece of our own music plays by; the app adds its track under that stem to
 *  the rendered ones. */
export const OWN_MUSIC_STEMS: Readonly<Record<OwnMapMusic, string>> = {
  colossalBossBattle: 'colossal_boss_battle',
};
