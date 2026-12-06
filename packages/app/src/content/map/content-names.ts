import { HumanPalettes } from '@open-northland/data';
import { type MapContentNames, type MapEquipmentNames, mapContentNames } from '@open-northland/map-format';
import { systems } from '@open-northland/sim';
import type { ContentIr } from '../ir/rows.js';
import { equipClassOf } from '../real-content.js';

/** The names of the served content, which a map's documents are checked against, or null for an IR
 *  without the pattern rows; any other lane the IR lacks names nothing. */
export function mapContentNamesOf(ir: ContentIr): MapContentNames | null {
  const { gfxPatterns, gfxPatternPointTypes, trianglePatternTypes } = ir;
  if (gfxPatterns === undefined || gfxPatternPointTypes === undefined || trianglePatternTypes === undefined)
    return null;
  const palettes = HumanPalettes.safeParse(ir.humanPalettes);
  return mapContentNames(
    {
      tribes: ir.tribes ?? [],
      animals: ir.animals ?? [],
      jobs: ir.jobs ?? [],
      goods: ir.goods ?? [],
      vehicles: ir.vehicles ?? [],
      weapons: ir.weapons ?? [],
      buildings: ir.buildings ?? [],
      jobExperience: ir.jobExperience ?? [],
      humanPalettes: palettes.success ? palettes.data : { recipes: [] },
      buildingSets: ir.buildingSets ?? [],
      buildingLooks: ir.buildingLooks ?? [],
      landscape: ir.landscape ?? [],
      landscapeGfx: ir.landscapeGfx ?? [],
      gfxPatternTransitions: ir.gfxPatternTransitions ?? [],
      gfxPatterns,
      gfxPatternPointTypes,
      trianglePatternTypes,
    },
    {
      equipment: equipmentNames(ir),
      bodies: (ir.jobs ?? []).flatMap((job) =>
        job.id !== undefined && systems.mayTakeOwnBody(ir.jobs ?? [], job.id) ? [job.id] : [],
      ),
    },
  );
}

/** The goods of the served content a placed person may hold, by the game's rule of who holds what. */
function equipmentNames(ir: ContentIr): MapEquipmentNames {
  const classes = (ir.goods ?? []).flatMap((good) => {
    const equip = equipClassOf(good);
    return equip === undefined ? [] : [{ good: good.id, equip }];
  });
  const jobs = new Set((ir.jobs ?? []).flatMap((job) => (job.id === undefined ? [] : [job.id])));
  return {
    goods: classes.map(({ good, equip }) => ({ good, slot: equip.category })),
    holders: [...jobs].flatMap((job) => {
      const goods = classes
        .filter(({ equip }) => systems.mayStartWith(ir.jobs ?? [], job, equip))
        .map(({ good }) => good);
      return goods.length === 0 ? [] : [{ job, goods }];
    }),
  };
}
