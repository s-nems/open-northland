import { professionDefForJob } from '@open-northland/content/catalog/professions';
import { formatMessage, messages } from '@open-northland/i18n';
import { systems } from '@open-northland/sim';
import { jobDisplayName } from '@open-northland/world/game/names';
import { isFighterTarget, unmetGoodRequirement } from '@open-northland/world/game/profession-unlocks';
import { num, settlerExperienceOf, settlerLearnedOf } from '@open-northland/world/game/snapshot/index';
import { type Comp, goodLabel, type UnitPanelModelContext } from './context.js';
import { experienceLabel } from './settler.js';

/** One upcoming-unlock row: progress toward a `needforjob` or `needforgood` threshold. */
export interface UnlockProgressRowModel {
  /** Whether the threshold unlocks a profession or a good. */
  readonly target: 'job' | 'good';
  /** The profession or the good the threshold unlocks. */
  readonly unlocks: string;
  /** The experience track this settler trains toward it. */
  readonly track: string;
  /** Summed repeats across the requirement's experience tracks. */
  readonly current: number;
  /** The requirement's `amount` times the match's learning slowdown. */
  readonly required: number;
}

/** Cap on listed rows, so a many-gated tribe table cannot flood the panel. */
const UPCOMING_UNLOCK_ROWS_MAX = 3;

/**
 * Progress toward what the settler's current job can unlock: unmet `needforjob` and `needforgood`
 * requirements whose experience tracks this job accrues, nearest first by progress ratio. A job target
 * must be one the profession picker offers and no fighter trade (barracks territory, never an XP
 * promise); a good target must be one the mission allows.
 * The repeats arithmetic shares the sim's `requirementRepeats`, so the forecast cannot disagree with the
 * gate.
 */
export function unlockProgressRows(
  ctx: UnitPanelModelContext,
  comps: Comp,
  learningGate: number | null,
): UnlockProgressRowModel[] {
  return unlockProgress(ctx, comps, learningGate).slice(0, UPCOMING_UNLOCK_ROWS_MAX);
}

/** Every row {@link unlockProgressRows} picks from, nearest first. */
export function unlockProgress(
  ctx: UnitPanelModelContext,
  comps: Comp,
  learningGate: number | null,
): UnlockProgressRowModel[] {
  if (learningGate === null) return [];
  const s = (comps.Settler ?? {}) as Comp;
  const jobType = num(s.jobType);
  const tribe = num(s.tribe);
  if (jobType === undefined || tribe === undefined) return [];
  const tribeType = ctx.tribes.find((t) => t.typeId === tribe);
  if (tribeType === undefined) return [];
  const owner = num((comps.Owner as { player?: unknown } | undefined)?.player);
  const points = settlerExperienceOf(comps);
  const learnedJobs = settlerLearnedOf(comps, 'job');
  const learnedGoods = settlerLearnedOf(comps, 'good');
  const rows: (UnlockProgressRowModel & { order: number })[] = [];
  for (const req of tribeType.jobRequirements) {
    if (req.requirement !== 'need') continue;
    if (req.target === 'job') {
      if (learnedJobs.includes(req.targetId)) continue;
      if (professionDefForJob(req.targetId) === undefined || isFighterTarget(ctx, req.targetId)) continue;
    } else {
      if (learnedGoods.includes(req.targetId)) continue;
      if (!(ctx.goodAllowed?.(req.targetId, tribe, owner) ?? true)) continue;
    }
    const tracks = req.experienceTypes.map((t) => ctx.jobExperience.find((d) => d.typeId === t));
    const reachable = tracks.findIndex((t) => t?.jobType === jobType);
    if (reachable < 0) continue;
    const current = systems.requirementRepeats(ctx.jobExperience, points, req.experienceTypes);
    const required = systems.neededRepeats(req, learningGate);
    if (current >= required) continue;
    // The row names the track this settler actually trains toward, not the line's first.
    const trackType = req.experienceTypes[reachable];
    const trackLabel =
      trackType !== undefined
        ? experienceLabel(ctx, trackType, tracks[reachable])
        : jobDisplayName(ctx, jobType);
    rows.push({
      target: req.target,
      unlocks: req.target === 'job' ? jobDisplayName(ctx, req.targetId) : goodLabel(ctx, req.targetId),
      track: trackLabel,
      current,
      required,
      // Ties break jobs before goods, then by id, so the list holds still between ticks.
      order: (req.target === 'job' ? 0 : ORDER_TARGET_SPAN) + req.targetId,
    });
  }
  rows.sort((a, b) => b.current / b.required - a.current / a.required || a.order - b.order);
  return rows.map(({ target, unlocks, track, current, required }) => ({
    target,
    unlocks,
    track,
    current,
    required,
  }));
}

/** Past every job id, so a good's tie-break order sorts after a job's. */
const ORDER_TARGET_SPAN = 1_000_000;

/** Why a settler may not make `goodType` yet under the tribe's `needforgood` table ("8/20 (Smith)"), or
 *  null once it has earned it. */
export function goodExperienceLock(
  ctx: UnitPanelModelContext,
  comps: Comp,
  learningGate: number | null,
  goodType: number,
): string | null {
  const tribe = num(((comps.Settler ?? {}) as Comp).tribe);
  const unmet = unmetGoodRequirement(ctx, learningGate, tribe, settlerExperienceOf(comps), goodType);
  if (unmet === null) return null;
  const trackType = unmet.experienceTypes[0];
  const track =
    trackType === undefined
      ? ''
      : experienceLabel(
          ctx,
          trackType,
          ctx.jobExperience.find((t) => t.typeId === trackType),
        );
  return formatMessage(messages().hud.settlerPanel.goodLock, {
    current: unmet.current,
    required: unmet.required,
    track,
  });
}
