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
import { describe, expect, it } from 'vitest';
import { type JobTables, withoutUnpermittedJobs } from '../../../src/stages/ir/permitted-jobs.js';

const CIVILIAN = 6;
const FISHER = 22;
/** A trade no tribe's `allowjob` list names. */
const UNPERMITTED = 23;
const FISH = 22;
const SHIP = 3;
const VIKING = 1;
const FRANK = 2;
const JEST = 16;

const job = (typeId: number): JobType => ({
  typeId,
  id: `job_${typeId}`,
  allowedAtomics: [],
  forbiddenAtomics: [],
});

const tribe = (typeId: number, permitted: readonly number[] | undefined): TribeRecord => ({
  typeId,
  id: `tribe_${typeId}`,
  atomicBindings: [
    { jobType: CIVILIAN, atomicId: JEST, animation: 'civilian_jest' },
    { jobType: UNPERMITTED, atomicId: JEST, animation: 'jester_jest' },
  ],
  jobEnables: [
    { jobType: FISHER, kind: 'job', targetId: UNPERMITTED },
    { jobType: FISHER, kind: 'good', targetId: FISH },
    { jobType: UNPERMITTED, kind: 'good', targetId: FISH },
  ],
  jobRequirements: [
    { requirement: 'need', target: 'job', targetId: FISHER, amount: 1, experienceTypes: [] },
    { requirement: 'train', target: 'job', targetId: UNPERMITTED, amount: 1, experienceTypes: [] },
    { requirement: 'need', target: 'good', targetId: UNPERMITTED, amount: 1, experienceTypes: [] },
  ],
  ...(permitted === undefined ? {} : { permissions: { job: [...permitted], house: [], good: [] } }),
});

const track = (typeId: number, jobType: number) =>
  ({ typeId, id: `track_${typeId}`, jobType, goodTypes: [] }) as unknown as HumanJobExperienceType;
const look = (job: number) => ({ tribe: VIKING, job }) as unknown as JobGraphics;
const anim = (job: number) => ({ tribe: VIKING, job, action: JEST }) as unknown as GfxAnimAtomic;
const walk = (job: number) => ({ tribe: VIKING, job, goodType: FISH }) as unknown as GfxWalkAtomic;
const inHouse = (job: number) => ({ tribe: VIKING, job, action: JEST, entries: [] }) as GfxInHouseProgram;

const tables = (tribes: readonly TribeRecord[]): JobTables => ({
  jobs: [job(CIVILIAN), job(FISHER), job(UNPERMITTED)],
  jobExperience: [track(1, FISHER), track(2, UNPERMITTED)],
  tribes,
  vehicles: [
    { typeId: SHIP, id: 'ship', passengerJobs: [CIVILIAN, UNPERMITTED, FISHER] } as unknown as VehicleType,
  ],
  gfxAtomics: [anim(CIVILIAN), anim(UNPERMITTED)],
  gfxWalkAtomics: [walk(FISHER), walk(UNPERMITTED)],
  gfxInHousePrograms: [inHouse(FISHER), inHouse(UNPERMITTED)],
  jobGraphics: [look(CIVILIAN), look(UNPERMITTED)],
  jobChanges: [
    { tribe: VIKING, job: FISHER, recipes: [] },
    { tribe: VIKING, job: UNPERMITTED, recipes: [] },
  ],
});

describe('withoutUnpermittedJobs', () => {
  it('drops a job no tribe permits with every row and list entry naming it, and keeps the permitted', () => {
    const out = withoutUnpermittedJobs(tables([tribe(VIKING, [CIVILIAN, FISHER]), tribe(FRANK, [CIVILIAN])]));
    expect(out.jobs.map((row) => row.typeId)).toEqual([CIVILIAN, FISHER]);
    expect(out.jobExperience.map((row) => row.jobType)).toEqual([FISHER]);
    expect(out.vehicles[0]?.passengerJobs).toEqual([CIVILIAN, FISHER]);
    const keyed = [
      out.gfxAtomics,
      out.gfxWalkAtomics,
      out.gfxInHousePrograms,
      out.jobGraphics,
      out.jobChanges,
    ];
    expect(keyed.map((rows) => rows.map((row) => row.job))).toEqual([
      [CIVILIAN],
      [FISHER],
      [FISHER],
      [CIVILIAN],
      [FISHER],
    ]);
    const [viking] = out.tribes;
    expect(viking?.atomicBindings.map((row) => row.jobType)).toEqual([CIVILIAN]);
    expect(viking?.jobEnables).toEqual([{ jobType: FISHER, kind: 'good', targetId: FISH }]);
    // A good of the same number as the dropped job stays required.
    expect(viking?.jobRequirements.map((row) => [row.target, row.targetId])).toEqual([
      ['job', FISHER],
      ['good', UNPERMITTED],
    ]);
  });

  it('drops nothing while a tribe carries no allow lists, which allows every job', () => {
    const out = withoutUnpermittedJobs(tables([tribe(VIKING, [CIVILIAN]), tribe(FRANK, undefined)]));
    expect(out.jobs.map((row) => row.typeId)).toEqual([CIVILIAN, FISHER, UNPERMITTED]);
    expect(out.tribes[0]?.jobEnables).toHaveLength(3);
  });
});
