import type {
  GfxAnimAtomic,
  GfxInHouseProgram,
  GfxWalkAtomic,
  HumanJobExperienceType,
  JobGraphics,
  JobType,
  TribeRecord,
  VehicleType,
} from '@open-northland/data';
import type { JobChangeRecipes } from './job-graphics.js';

/** The extracted tables that name a job by its type id in a row or a list entry. */
export interface JobTables {
  readonly jobs: readonly JobType[];
  readonly jobExperience: readonly HumanJobExperienceType[];
  readonly tribes: readonly TribeRecord[];
  readonly vehicles: readonly VehicleType[];
  readonly gfxAtomics: readonly GfxAnimAtomic[];
  readonly gfxWalkAtomics: readonly GfxWalkAtomic[];
  readonly gfxInHousePrograms: readonly GfxInHouseProgram[];
  readonly jobGraphics: readonly JobGraphics[];
  readonly jobChanges: readonly JobChangeRecipes[];
}

export interface PermittedJobTables {
  readonly jobs: JobType[];
  readonly jobExperience: HumanJobExperienceType[];
  readonly tribes: TribeRecord[];
  readonly vehicles: VehicleType[];
  readonly gfxAtomics: GfxAnimAtomic[];
  readonly gfxWalkAtomics: GfxWalkAtomic[];
  readonly gfxInHousePrograms: GfxInHouseProgram[];
  readonly jobGraphics: JobGraphics[];
  readonly jobChanges: JobChangeRecipes[];
}

/**
 * The tables without every job no tribe permits, and without each row and list entry that names one.
 * A job is permitted when some tribe's `allowjob` list names it; a tribe without the lists allows every
 * job. A reference whose removal would change a kept rule (a base job, a weapon class, a workplace post,
 * a house's discovery) is left for the cross-reference check to refuse.
 */
export function withoutUnpermittedJobs(tables: JobTables): PermittedJobTables {
  const dropped = unpermittedJobs(tables);
  const kept = (job: number): boolean => !dropped.has(job);
  const keyed = <Row extends { readonly job: number }>(rows: readonly Row[]): Row[] =>
    rows.filter((row) => kept(row.job));
  return {
    jobs: tables.jobs.filter((job) => kept(job.typeId)),
    jobExperience: tables.jobExperience.filter((track) => kept(track.jobType)),
    tribes: tables.tribes.map((tribe) => withoutJobs(tribe, kept)),
    vehicles: tables.vehicles.map((vehicle) =>
      vehicle.passengerJobs.every(kept)
        ? vehicle
        : { ...vehicle, passengerJobs: vehicle.passengerJobs.filter(kept) },
    ),
    gfxAtomics: keyed(tables.gfxAtomics),
    gfxWalkAtomics: keyed(tables.gfxWalkAtomics),
    gfxInHousePrograms: keyed(tables.gfxInHousePrograms),
    jobGraphics: keyed(tables.jobGraphics),
    jobChanges: keyed(tables.jobChanges),
  };
}

function unpermittedJobs({ jobs, tribes }: JobTables): ReadonlySet<number> {
  const permitted = new Set<number>();
  for (const tribe of tribes) {
    if (tribe.permissions === undefined) return new Set();
    for (const job of tribe.permissions.job) permitted.add(job);
  }
  return new Set(jobs.flatMap((job) => (permitted.has(job.typeId) ? [] : [job.typeId])));
}

/** `tribe` without the atomic bindings, tech-graph edges and requirements naming a job `kept` refuses. */
function withoutJobs(tribe: TribeRecord, kept: (job: number) => boolean): TribeRecord {
  return {
    ...tribe,
    atomicBindings: tribe.atomicBindings.filter((binding) => kept(binding.jobType)),
    jobEnables: tribe.jobEnables.filter(
      (edge) => kept(edge.jobType) && (edge.kind !== 'job' || kept(edge.targetId)),
    ),
    jobRequirements: tribe.jobRequirements.filter((row) => row.target !== 'job' || kept(row.targetId)),
  };
}
