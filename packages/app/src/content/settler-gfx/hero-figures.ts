import type { HeroFigure } from '@open-northland/audio';
import { systems } from '@open-northland/sim';
import { isFrankishHeroineSlot } from '../../catalog/jobs.js';

/** The rows a hero's figure is read from, which the IR and a content set both hold. */
export interface HeroFigureRows {
  readonly jobs?: readonly { readonly typeId?: number; readonly id?: string }[];
  readonly jobGraphics?: readonly { readonly tribe: number; readonly job: number }[];
}

/**
 * The hero jobs each tribe draws with the hero's own figure: those it authors a `[jobbasegraphics]`
 * record for. Any other hero of the tribe wears its class's soldier, and the Frankish heroine slot's
 * record is Santa Claus, so neither speaks with the hero's voice nor stands among the heroes an editor
 * places.
 */
export function heroFigures(ir: HeroFigureRows): HeroFigure[] {
  const heroJobs = new Set<number>();
  for (const { typeId, id } of ir.jobs ?? []) {
    if (typeId !== undefined && id !== undefined && systems.isHeroJobRow({ id })) heroJobs.add(typeId);
  }
  return (ir.jobGraphics ?? [])
    .filter(({ tribe, job }) => heroJobs.has(job) && !isFrankishHeroineSlot(tribe, job))
    .map(({ tribe, job }) => ({ tribe, job }));
}
