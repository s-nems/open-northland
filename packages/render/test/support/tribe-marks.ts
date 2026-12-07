import { tribeMarkLookup } from '../../src/data/effects/blood-appearance.js';

/** The monster tribes' marks as the pack gives them: weresnake 5, werewolf 6, dragon 42. */
export const MONSTER_MARKS = tribeMarkLookup([
  { typeId: 5, bloodColor: 'slateblue', noFootprints: true },
  { typeId: 6, bloodColor: 'darkred', bloodVolumePct: 150 },
  { typeId: 42, bloodColor: 'burgundy', bloodVolumePct: 250 },
]);
