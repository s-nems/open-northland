import type { HeroFigure } from '@open-northland/audio';
import { isFrankishHeroineSlot } from '../../catalog/jobs.js';

/** The rows a hero's figure is read from, which the IR and a content set both hold. */
export interface HeroFigureRows {
  readonly jobs?: readonly {
    readonly typeId?: number;
    readonly plays?: { readonly hero?: number | undefined } | undefined;
  }[];
  readonly jobGraphics?: readonly { readonly tribe: number; readonly job: number }[];
}

/**
 * The heroes each tribe draws with the hero's own figure, with the job each is played as: those whose job
 * the tribe authors a `[jobbasegraphics]` record for. Any other hero of the tribe wears its class's
 * soldier, and the Frankish heroine slot's record is Santa Claus, so neither speaks with the hero's voice
 * nor stands among the heroes an editor places.
 */
export function heroFigures(ir: HeroFigureRows): (HeroFigure & { readonly job: number })[] {
  const heroOfJob = new Map<number, number>();
  for (const { typeId, plays } of ir.jobs ?? []) {
    if (typeId !== undefined && plays?.hero !== undefined) heroOfJob.set(typeId, plays.hero);
  }
  return (ir.jobGraphics ?? []).flatMap(({ tribe, job }) => {
    const hero = heroOfJob.get(job);
    return hero === undefined || isFrankishHeroineSlot(tribe, job) ? [] : [{ tribe, job, hero }];
  });
}
