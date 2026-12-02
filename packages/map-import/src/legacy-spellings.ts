import { type ContentNameAliases, type ContentNameSpace, currentName } from '@open-northland/data';
import { CONTENT_NAME_ALIASES } from '@open-northland/data/map-format';

/**
 * Names the original's maps spell that the pack spells otherwise, each to the pack's spelling of the
 * same record: typos, a Germanism, a god's misspelt statue, crew names the original repeats and an
 * offensive palette name, fixed before the map format froze. Only the conversion of an original reads
 * them; it writes the pack's spelling, the only one a map of the format holds.
 */
export const LEGACY_SPELLINGS: ContentNameAliases = {
  tribes: { deers: 'deer' },
  // A crew name the original repeats joins the first record that bears it.
  jobs: { civilist: 'civilian', vehicle_cart: 'vehicle_handcart', vehicle_ship: 'vehicle_ship_small' },
  goods: { sword_shord: 'sword_short' },
  // The tailor's workshop, which the original spells sewery.
  buildings: { work_sewery_00: 'work_tailor_00', work_sewery_01: 'work_tailor_01' },
  houses: {
    'byzantine manson': 'byzantine mansion',
    'saracen mosqe': 'saracen mosque',
    'viking sewery': 'viking tailor',
    'egypt sewery': 'egypt tailor',
    'saracen sewery': 'saracen tailor',
  },
  palettes: { nword: 'dark skin' },
  landscape: { noird: 'njord' },
};

/** `name` of `space` as the pack spells it now, whether an original or an older pack spelled it so. */
export function spelledNow(space: ContentNameSpace, name: string): string {
  return currentName(CONTENT_NAME_ALIASES, space, currentName(LEGACY_SPELLINGS, space, name));
}
