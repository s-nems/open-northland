import {
  GOOD_SLOTS_PER_TRACK,
  HumanJobExperienceType,
  type JobEnables,
  type JobEnablesKind,
  type JobRequirement,
  type JobRequirementKind,
  type JobRequirementTarget,
  JobType,
  MonsterTribe,
  TribeRecord,
} from '@open-northland/data';
import type { RuleSection } from '../grammar.js';
import { makeSource, requireTypeId, type SourceRef, slug } from '../ir-fields.js';
import { findProps, getAllIntValues, getInt, getIntList, getStr } from '../props.js';

export function extractJobs(sections: readonly RuleSection[], src: SourceRef): JobType[] {
  const jobs: JobType[] = [];
  for (const sec of sections) {
    if (sec.name !== 'jobtype') continue;
    const typeId = requireTypeId(sec, 'jobtype', src);
    const name = getStr(sec, 'name');
    jobs.push(
      JobType.parse({
        typeId,
        id: name ? slug(name) : `job_${typeId}`,
        name,
        allowedAtomics: getIntList(sec, 'allowatomic'),
        baseJob: getInt(sec, 'baseatomics'),
        forbiddenAtomics: getIntList(sec, 'forbidatomic'),
        needsReligion: getInt(sec, 'needsReligionFlag') === 1,
        ignoresHomeHouse: getInt(sec, 'ignoresHomeHouseFlag') === 1,
        changesProduction: optionalFlag(getInt(sec, 'userCanChangeProductionFlag')),
        needsWorkHouse: optionalFlag(getInt(sec, 'mustHaveWorkHouseFlag')),
        needsFinishedWorkHouse: optionalFlag(getInt(sec, 'mustHaveFinishedWorkHouseFlag')),
        source: makeSource(src, 'jobtype'),
      }),
    );
  }
  return jobs;
}

/** A `0`/`1` flag the record may leave out; the reader owns the default for an absent one. */
function optionalFlag(value: number | undefined): boolean | undefined {
  return value === undefined ? undefined : value === 1;
}

/** A track always names its owning `job`, so a record without one throws. */
export function extractJobExperience(
  sections: readonly RuleSection[],
  src: SourceRef,
): HumanJobExperienceType[] {
  const tracks: HumanJobExperienceType[] = [];
  for (const sec of sections) {
    if (sec.name !== 'humanjobexperiencetype') continue;
    const typeId = requireTypeId(sec, 'humanjobexperiencetype', src);
    const name = getStr(sec, 'name');
    const jobType = getInt(sec, 'job');
    if (jobType === undefined) {
      throw new Error(`ini: [humanjobexperiencetype] without a numeric \`job\` in ${src.file}`);
    }
    tracks.push(
      HumanJobExperienceType.parse({
        typeId,
        id: name ? slug(name) : `jobxp_${typeId}`,
        name,
        jobType,
        goodTypes: getAllIntValues(sec, 'good').slice(0, GOOD_SLOTS_PER_TRACK),
        experienceFactor: getInt(sec, 'experiencefactor'),
        baseRepeatCounter: getInt(sec, 'baserepeatcounter'),
        source: makeSource(src, 'humanjobexperiencetype'),
      }),
    );
  }
  return tracks;
}

const JOB_ENABLES_KIND: Readonly<Record<string, JobEnablesKind>> = {
  jobEnablesGood: 'good',
  jobEnablesHouse: 'house',
  jobEnablesJob: 'job',
  jobEnablesVehicle: 'vehicle',
};

/** The four kinds interleave within a job's block, so one file-order pass keeps the source order. */
function extractJobEnables(sec: RuleSection): JobEnables[] {
  const edges: JobEnables[] = [];
  for (const p of sec.props) {
    const kind = JOB_ENABLES_KIND[p.key];
    if (kind === undefined) continue;
    const jobType = Number.parseInt(p.values[0] ?? '', 10);
    const targetId = Number.parseInt(p.values[1] ?? '', 10);
    if (Number.isNaN(jobType) || Number.isNaN(targetId)) continue;
    edges.push({ jobType, kind, targetId });
  }
  return edges;
}

const JOB_REQUIREMENT_KEY: Readonly<
  Record<string, { requirement: JobRequirementKind; target: JobRequirementTarget }>
> = {
  needforjob: { requirement: 'need', target: 'job' },
  needforgood: { requirement: 'need', target: 'good' },
  trainforjob: { requirement: 'train', target: 'job' },
  trainforgood: { requirement: 'train', target: 'good' },
};

/** A line with no experience-type id still yields a record; only a missing target or amount skips it. */
function extractJobRequirements(sec: RuleSection): JobRequirement[] {
  const reqs: JobRequirement[] = [];
  for (const p of sec.props) {
    const decomposed = JOB_REQUIREMENT_KEY[p.key];
    if (decomposed === undefined) continue;
    const targetId = Number.parseInt(p.values[0] ?? '', 10);
    const amount = Number.parseInt(p.values[1] ?? '', 10);
    if (Number.isNaN(targetId) || Number.isNaN(amount)) continue;
    const experienceTypes: number[] = [];
    for (const raw of p.values.slice(2)) {
      const expType = Number.parseInt(raw, 10);
      if (!Number.isNaN(expType)) experienceTypes.push(expType);
    }
    reqs.push({ ...decomposed, targetId, amount, experienceTypes });
  }
  return reqs;
}

/** Original behavior: a person's weapon resets to type 1. Whether a monster's claw stays equipped
 *  across all five body-form job changes is not traced; keeping it there is an approximation. */
const MONSTER_INITIAL_WEAPON_TYPE = 1;

/** A record's `<key> 1` flag, absent unless it is set. */
function setFlag(sec: RuleSection, key: string): true | undefined {
  return getInt(sec, key) === 1 ? true : undefined;
}

/** The keys that rule a monster tribe, which only a tribe with a form may carry. */
const MONSTER_RULE_KEYS = ['monsterHitpoints', 'monsterAttackStanceFlag', 'monsterHideFlag'] as const;

/** A record's `<key> <n>` number, undefined when absent; a value that is no integer throws. */
function strictInt(sec: RuleSection, key: string, src: SourceRef): number | undefined {
  const raw = findProps(sec, key)[0]?.values[0];
  if (raw === undefined) return undefined;
  if (!/^-?\d+$/.test(raw)) throw new Error(`ini: \`${key} ${raw}\` is no whole number in ${src.file}`);
  return Number.parseInt(raw, 10);
}

/** A record's monster tribe from its `monsterForm <job> "<species>"` lines and `monster*` rules; undefined
 *  for a record without a form. A form line without a job number and a species name throws, and so does
 *  a rule on a record without a form. */
function extractMonster(sec: RuleSection, src: SourceRef): MonsterTribe | undefined {
  const forms = findProps(sec, 'monsterForm').map((p) => {
    const jobType = Number.parseInt(p.values[0] ?? '', 10);
    const species = p.values[1];
    if (Number.isNaN(jobType) || species === undefined || species === '')
      throw new Error(`ini: \`monsterForm\` without a job and a species in ${src.file}`);
    return { jobType, species };
  });
  if (forms.length === 0) {
    const stray = MONSTER_RULE_KEYS.find((key) => findProps(sec, key).length > 0);
    if (stray !== undefined)
      throw new Error(`ini: \`${stray}\` on a tribe without a \`monsterForm\` in ${src.file}`);
    return undefined;
  }
  return MonsterTribe.parse({
    forms,
    hitpoints: strictInt(sec, 'monsterHitpoints', src),
    startsInAttack: setFlag(sec, 'monsterAttackStanceFlag'),
    hide: setFlag(sec, 'monsterHideFlag'),
  });
}

/** The readable mod `tribetypes.ini` covers the playable tribes and the animal tribes alike. */
export function extractTribes(sections: readonly RuleSection[], src: SourceRef): TribeRecord[] {
  const tribes: TribeRecord[] = [];
  for (const sec of sections) {
    if (sec.name !== 'tribetype') continue;
    const typeId = requireTypeId(sec, 'tribetype', src);
    const name = getStr(sec, 'name');
    const atomicBindings: { jobType: number; atomicId: number; animation: string }[] = [];
    for (const p of findProps(sec, 'setatomic')) {
      const jobType = Number.parseInt(p.values[0] ?? '', 10);
      const atomicId = Number.parseInt(p.values[1] ?? '', 10);
      const animation = p.values[2];
      if (Number.isNaN(jobType) || Number.isNaN(atomicId) || animation === undefined) continue;
      atomicBindings.push({ jobType, atomicId, animation });
    }
    const monster = extractMonster(sec, src);
    tribes.push(
      TribeRecord.parse({
        typeId,
        id: name ? slug(name) : `tribe_${typeId}`,
        name,
        naturalWeaponType: monster === undefined ? undefined : MONSTER_INITIAL_WEAPON_TYPE,
        monster,
        ownSkin: setFlag(sec, 'ownSkinFlag'),
        bloodColor: getStr(sec, 'bloodColor'),
        bloodVolumePct: strictInt(sec, 'bloodVolume', src),
        noFootprints: setFlag(sec, 'noFootprintsFlag'),
        atomicBindings,
        permissions: {
          job: getIntList(sec, 'allowjob'),
          house: getIntList(sec, 'allowhouse'),
          good: getIntList(sec, 'allowgood'),
        },
        technology: extractTechnology(sec),
        jobEnables: extractJobEnables(sec),
        jobRequirements: extractJobRequirements(sec),
        source: makeSource(src, 'tribetype'),
      }),
    );
  }
  return tribes;
}

function extractTechnology(sec: RuleSection) {
  const houses = new Map<number, { house: number; jobs: number[]; goods: number[] }>();
  for (const p of sec.props) {
    if (p.key !== 'toBuildHouseNeedJob' && p.key !== 'toBuildHouseNeedGood') continue;
    const [house, ...ids] = p.values.map(Number);
    if (house === undefined || !Number.isInteger(house) || !ids.every(Number.isInteger)) continue;
    let row = houses.get(house);
    if (row === undefined) {
      row = { house, jobs: [], goods: [] };
      houses.set(house, row);
    }
    const targets = p.key === 'toBuildHouseNeedJob' ? row.jobs : row.goods;
    for (const id of ids) if (!targets.includes(id)) targets.push(id);
  }
  return { houses: [...houses.values()] };
}
