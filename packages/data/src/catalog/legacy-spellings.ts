import type { ContentNameAliases } from '../map-format/content-aliases.js';

/**
 * Names the original's maps spell that the pack spells otherwise, each to the pack's spelling of the
 * same record: typos, crew names the original repeats and an offensive palette name, fixed before the
 * map format froze. A conversion of an original reads them through the content joins; a map of the
 * format holds the pack's spelling only.
 */
export const LEGACY_SPELLINGS: ContentNameAliases = {
  tribes: { deers: 'deer' },
  // A crew name the original repeats joins the first record that bears it.
  jobs: { vehicle_cart: 'vehicle_handcart', vehicle_ship: 'vehicle_ship_small' },
  goods: { sword_shord: 'sword_short' },
  houses: { 'byzantine manson': 'byzantine mansion', 'saracen mosqe': 'saracen mosque' },
  palettes: { nword: 'dark skin' },
};
