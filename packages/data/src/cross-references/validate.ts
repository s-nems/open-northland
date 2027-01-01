import { cadaverStageGoods } from '../cadaver.js';
import { firstByTypeId } from '../lookup.js';
import { takesArms, weaponClassOf } from '../played-job.js';
import {
  type ContentSet,
  type JobEnablesKind,
  type JobRequirementTarget,
  LOGIC_TYPE_NONE,
  type MonsterTribe,
  type SpeciesType,
} from '../schema/index.js';
import { checkHumanPalettes } from './human-palettes.js';

/** Whether `job` is folded: its row plays another profession than its own. */
function isFolded(job: ContentSet['jobs'][number] | undefined): boolean {
  return job?.plays !== undefined && job.plays.profession !== job.typeId;
}

/** Reject a set whose numeric references dangle, at load rather than as a crash mid-game. */
export function validateCrossReferences(set: ContentSet): void {
  const ids = buildIdSets(set);
  const errors = CHECKS.flatMap((check) => check(set, ids));

  if (errors.length > 0) {
    throw new Error(`Content cross-reference validation failed:\n  - ${errors.join('\n  - ')}`);
  }
}

type CrossReferenceCheck = (set: ContentSet, ids: IdSets) => readonly string[];

/** Every check, in the order their errors are reported; the combined report's order is asserted. */
const CHECKS: readonly CrossReferenceCheck[] = [
  checkGoodProduction,
  checkBuildings,
  checkTribes,
  checkBuildingLooks,
  checkWeaponsAndArmor,
  checkAnimals,
  checkCadaverGoods,
  checkLandscapeGfx,
  checkLandscapeGroups,
  checkGoodLandscape,
  checkGatheringPipeline,
  checkGatheringPipelineSource,
  checkTerrainPatterns,
  checkJobs,
  checkPeople,
  checkFoldedJobs,
  checkJobExperience,
  checkVehicles,
  checkHumanPalettes,
  checkPersonalNames,
  checkAttackAlerts,
];

/** The id-sets every `check*` resolves references against, built once from the set. */
interface IdSets {
  readonly goodIds: ReadonlySet<number>;
  readonly jobIds: ReadonlySet<number>;
  readonly buildingIds: ReadonlySet<number>;
  readonly vehicleIds: ReadonlySet<number>;
  readonly tribeIds: ReadonlySet<number>;
  readonly landscapeIds: ReadonlySet<number>;
  /** Keyed by each record's own `.index`, which need not match its position in the table. */
  readonly landscapeGfxIndices: ReadonlySet<number>;
  readonly patternIds: ReadonlySet<number>;
  readonly armorIds: ReadonlySet<number>;
}

function buildIdSets(set: ContentSet): IdSets {
  return {
    goodIds: new Set(set.goods.map((g) => g.typeId)),
    jobIds: new Set(set.jobs.map((j) => j.typeId)),
    buildingIds: new Set(set.buildings.map((b) => b.typeId)),
    vehicleIds: new Set(set.vehicles.map((v) => v.typeId)),
    tribeIds: new Set(set.tribes.map((t) => t.typeId)),
    landscapeIds: new Set(set.landscape.map((l) => l.typeId)),
    landscapeGfxIndices: new Set(set.landscapeGfx.map((g) => g.index)),
    patternIds: new Set(set.gfxPatterns.map((p) => p.id)),
    armorIds: new Set(set.armor.map((a) => a.typeId)),
  };
}

function checkGoodProduction(set: ContentSet, { goodIds, buildingIds }: IdSets): string[] {
  const errors: string[] = [];
  for (const g of set.goods) {
    for (const inp of g.productionInputs) {
      if (!goodIds.has(inp.goodType))
        errors.push(`good "${g.id}" consumes unknown input goodType ${inp.goodType}`);
    }
    if (g.vehicleHouse !== undefined && !buildingIds.has(g.vehicleHouse))
      errors.push(`good "${g.id}" opens unknown vehicle house buildingType ${g.vehicleHouse}`);
  }
  return errors;
}

function checkBuildings(set: ContentSet, { goodIds, jobIds, vehicleIds }: IdSets): string[] {
  const errors: string[] = [];
  for (const b of set.buildings) {
    for (const w of b.workers) {
      if (!jobIds.has(w.jobType)) errors.push(`building "${b.id}" references unknown jobType ${w.jobType}`);
    }
    if (b.vehicleType !== undefined && !vehicleIds.has(b.vehicleType))
      errors.push(`building "${b.id}" spawns unknown vehicleType ${b.vehicleType}`);
    for (const s of b.stock) {
      if (!goodIds.has(s.goodType))
        errors.push(`building "${b.id}" references unknown goodType ${s.goodType}`);
    }
    for (const g of b.produces) {
      if (!goodIds.has(g)) errors.push(`building "${b.id}" produces unknown goodType ${g}`);
    }
    for (const c of b.construction) {
      if (!goodIds.has(c.goodType))
        errors.push(`building "${b.id}" construction needs unknown goodType ${c.goodType}`);
    }
    for (const recipe of b.recipes) {
      for (const io of [...recipe.inputs, ...recipe.outputs]) {
        if (!goodIds.has(io.goodType))
          errors.push(`building "${b.id}" recipe references unknown goodType ${io.goodType}`);
      }
    }
    if (b.refillsOwnStock && b.recipes.length > 0)
      errors.push(`building "${b.id}" refills its own stock and also carries a recipe`);
  }
  return errors;
}

interface ReferenceTarget {
  readonly idSet: keyof IdSets;
  readonly label: string;
}

const JOB_ENABLES_TARGET: Readonly<Record<JobEnablesKind, ReferenceTarget>> = {
  good: { idSet: 'goodIds', label: 'goodType' },
  house: { idSet: 'buildingIds', label: 'buildingType' },
  job: { idSet: 'jobIds', label: 'jobType' },
  vehicle: { idSet: 'vehicleIds', label: 'vehicleType' },
};

const JOB_REQUIREMENT_TARGET: Readonly<Record<JobRequirementTarget, ReferenceTarget>> = {
  job: { idSet: 'jobIds', label: 'jobType' },
  good: { idSet: 'goodIds', label: 'goodType' },
};

function checkTribes(set: ContentSet, ids: IdSets): string[] {
  const { jobIds } = ids;
  const errors: string[] = [];
  const weaponTypesByTribe = new Map<number, Set<number>>();
  for (const weapon of set.weapons) {
    if (weapon.tribeType === undefined) continue;
    let types = weaponTypesByTribe.get(weapon.tribeType);
    if (types === undefined) {
      types = new Set<number>();
      weaponTypesByTribe.set(weapon.tribeType, types);
    }
    types.add(weapon.typeId);
  }
  const animalTribes = new Set(set.animals.map((animal) => animal.tribeType));
  for (const t of set.tribes) {
    // Wildlife is the tribe an `[animaltype]` record names, and no other kind holds one.
    if ((t.kind === 'animal') !== animalTribes.has(t.typeId))
      errors.push(
        `tribe "${t.id}" is of kind ${t.kind} ${t.kind === 'animal' ? 'without' : 'with'} an animal record`,
      );
    if (t.naturalWeaponType !== undefined && !weaponTypesByTribe.get(t.typeId)?.has(t.naturalWeaponType))
      errors.push(`tribe "${t.id}" naturalWeaponType ${t.naturalWeaponType} has no scoped weapon`);
    // A monster tribe plays each form as a job it permits, and only a monster tribe has forms.
    if ((t.kind === 'monster') !== (t.monster !== undefined))
      errors.push(
        `tribe "${t.id}" is of kind ${t.kind} ${t.monster === undefined ? 'without' : 'with'} monster forms`,
      );
    if (t.kind === 'monster' && (t.permissions?.house.length ?? 0) > 0)
      errors.push(`tribe "${t.id}" is a monster tribe that allows houses`);
    const formJobs = new Set<number>();
    for (const { jobType, species } of t.monster?.forms ?? []) {
      // A figure is found by its tribe and job, so one job plays one form.
      if (formJobs.has(jobType)) errors.push(`tribe "${t.id}" plays two forms as jobType ${jobType}`);
      formJobs.add(jobType);
      if (!jobIds.has(jobType))
        errors.push(`tribe "${t.id}" plays species "${species}" as unknown jobType ${jobType}`);
      else if (t.permissions !== undefined && !t.permissions.job.includes(jobType))
        errors.push(
          `tribe "${t.id}" plays species "${species}" as jobType ${jobType}, which it does not allow`,
        );
    }
    // Atomic ids resolve against no extracted table (see `AtomicId`), so only the binding's job is checked.
    for (const b of t.atomicBindings) {
      if (!jobIds.has(b.jobType))
        errors.push(`tribe "${t.id}" binds atomic ${b.atomicId} to unknown jobType ${b.jobType}`);
    }
    for (const e of t.jobEnables) {
      if (!jobIds.has(e.jobType))
        errors.push(`tribe "${t.id}" jobEnables-edge has unknown jobType ${e.jobType}`);
      const target = JOB_ENABLES_TARGET[e.kind];
      if (!ids[target.idSet].has(e.targetId))
        errors.push(`tribe "${t.id}" job ${e.jobType} enables unknown ${target.label} ${e.targetId}`);
    }
    for (const row of t.technology?.houses ?? []) {
      if (!ids.buildingIds.has(row.house))
        errors.push(`tribe "${t.id}" technology references unknown buildingType ${row.house}`);
      for (const job of row.jobs)
        if (!jobIds.has(job))
          errors.push(`tribe "${t.id}" house ${row.house} requires unknown jobType ${job}`);
      for (const good of row.goods)
        if (!ids.goodIds.has(good))
          errors.push(`tribe "${t.id}" house ${row.house} requires unknown goodType ${good}`);
    }
    for (const r of t.jobRequirements) {
      const target = JOB_REQUIREMENT_TARGET[r.target];
      if (!ids[target.idSet].has(r.targetId))
        errors.push(
          `tribe "${t.id}" ${r.requirement}for${r.target} requires unknown ${target.label} ${r.targetId}`,
        );
    }
  }
  return errors;
}

function checkWeaponsAndArmor(set: ContentSet, { goodIds, jobIds }: IdSets): string[] {
  const errors: string[] = [];
  // The extractor drops the `goodtype 0` natural-weapon sentinel to undefined, so an absent goodType
  // is not a dangling reference.
  for (const w of set.weapons) {
    if (w.jobType !== undefined && !jobIds.has(w.jobType))
      errors.push(`weapon "${w.id}" references unknown jobType ${w.jobType}`);
    if (w.goodType !== undefined && !goodIds.has(w.goodType))
      errors.push(`weapon "${w.id}" references unknown goodType ${w.goodType}`);
  }
  for (const a of set.armor) {
    if (a.goodType !== undefined && !goodIds.has(a.goodType))
      errors.push(`armor "${a.id}" references unknown goodType ${a.goodType}`);
  }
  return errors;
}

// An animal record keys on `tribeType`, not `type`: its identity is its owning tribe.
function checkAnimals(set: ContentSet, { tribeIds }: IdSets): string[] {
  const errors: string[] = [];
  for (const a of set.animals) {
    if (!tribeIds.has(a.tribeType))
      errors.push(`animal "${a.id}" references unknown tribeType ${a.tribeType}`);
  }
  return errors;
}

// A carcass is one node re-armed good-to-good in place, and the sim's resource dormancy index captures a
// node's harvest atomic once at spawn, so every cadaver good must share one harvest atomic.
function checkCadaverGoods(set: ContentSet): string[] {
  const errors: string[] = [];
  const goods = firstByTypeId(set.goods);
  const atomics = new Set<number>();
  for (const goodType of cadaverStageGoods(set.landscape)) {
    const good = goods.get(goodType);
    if (good === undefined) errors.push(`cadaver stage yields unknown goodType ${goodType}`);
    else if (good.atomics.harvest === undefined)
      errors.push(`cadaver stage yields good "${good.id}" with no harvest atomic`);
    else atomics.add(good.atomics.harvest);
  }
  if (atomics.size > 1) errors.push('cadaver stages yield goods with differing harvest atomics');
  return errors;
}

function checkLandscapeGfx(set: ContentSet, { landscapeIds, landscapeGfxIndices }: IdSets): string[] {
  const errors: string[] = [];
  for (const g of set.landscapeGfx) {
    const label = `landscapeGfx "${g.editName ?? `#${g.index}`}"`;
    if (g.logicType !== LOGIC_TYPE_NONE && !landscapeIds.has(g.logicType))
      errors.push(`${label} references unknown landscape typeId ${g.logicType}`);
    for (const target of [g.cutTarget, g.stageEndTarget]) {
      if (target !== undefined && !landscapeGfxIndices.has(target))
        errors.push(`${label} transitions to unknown landscapeGfx index ${target}`);
    }
  }
  return errors;
}

function checkLandscapeGroups(set: ContentSet): string[] {
  const names = new Set(set.landscapeGfx.flatMap((g) => (g.editName === undefined ? [] : [g.editName])));
  return set.landscapeGroups.flatMap((group) =>
    group.items.flatMap((item) =>
      names.has(item.graphic)
        ? []
        : [`landscape group "${group.name}" places unknown landscapeGfx "${item.graphic}"`],
    ),
  );
}

/** The ordered stages of a good's gathering chain. */
const GATHERING_STAGES = ['harvest', 'pickup', 'store'] as const;

function checkGoodLandscape(set: ContentSet, { landscapeIds }: IdSets): string[] {
  const errors: string[] = [];
  for (const g of set.goods) {
    if (g.landscapeType !== undefined && !landscapeIds.has(g.landscapeType))
      errors.push(`good "${g.id}" references unknown landscape typeId ${g.landscapeType}`);
    if (g.gathering) {
      for (const stage of GATHERING_STAGES) {
        const id = g.gathering[stage];
        if (id !== undefined && !landscapeIds.has(id))
          errors.push(`good "${g.id}" gathering ${stage} references unknown landscape typeId ${id}`);
      }
    }
  }
  return errors;
}

function checkGatheringPipeline(
  set: ContentSet,
  { goodIds, landscapeIds, landscapeGfxIndices }: IdSets,
): string[] {
  const errors: string[] = [];
  for (const p of set.gatheringPipeline) {
    if (!goodIds.has(p.goodType))
      errors.push(`gatheringPipeline good "${p.goodId}" references unknown goodType ${p.goodType}`);
    for (const stage of GATHERING_STAGES) {
      const s = p[stage];
      if (s === undefined) continue;
      if (!landscapeIds.has(s.landscapeType))
        errors.push(
          `gatheringPipeline good "${p.goodId}" ${stage} references unknown landscape typeId ${s.landscapeType}`,
        );
      for (const idx of s.gfxIndices) {
        if (!landscapeGfxIndices.has(idx))
          errors.push(
            `gatheringPipeline good "${p.goodId}" ${stage} references unknown landscapeGfx index ${idx}`,
          );
      }
    }
  }
  return errors;
}

/** A pipeline restates facts of its good. Consumers read some off the good and some off the pipeline, so
 *  copies that differ would join a good to the wrong landscape. A good the set lacks is
 *  {@link checkGatheringPipeline}'s error. */
function checkGatheringPipelineSource(set: ContentSet): string[] {
  const goods = firstByTypeId(set.goods);
  return set.gatheringPipeline.flatMap((p) => {
    const good = goods.get(p.goodType);
    if (good === undefined) return [];
    const copies: readonly (readonly [fact: string, copy: unknown, source: unknown])[] = [
      ['goodId', p.goodId, good.id],
      ['harvestAtomic', p.harvestAtomic, good.atomics.harvest],
      ['bioLandscape', p.bioLandscape, good.gathering?.bioLandscape ?? false],
      ...GATHERING_STAGES.map(
        (stage) => [`${stage} landscapeType`, p[stage]?.landscapeType, good.gathering?.[stage]] as const,
      ),
    ];
    return copies.flatMap(([fact, copy, source]) =>
      copy === source
        ? []
        : [
            `gatheringPipeline of good "${good.id}" has ${fact} ${copy ?? 'none'}, the good ${source ?? 'none'}`,
          ],
    );
  });
}

// An empty pattern table means the set does not carry it, not that every representative pick dangles.
function checkTerrainPatterns(set: ContentSet, { patternIds }: IdSets): string[] {
  if (set.gfxPatterns.length === 0) return [];
  const errors: string[] = [];
  for (const t of set.terrainPatterns) {
    if (!patternIds.has(t.patternId))
      errors.push(`terrainPattern for typeId ${t.typeId} references unknown patternId ${t.patternId}`);
  }
  return errors;
}

// `resolveJobAtomics` tolerates a dangling or cyclic `baseJob` by inheriting nothing, which would
// leave a job quietly short of atomics, so both faults are caught here instead.
function checkJobs(set: ContentSet, { armorIds, jobIds }: IdSets): string[] {
  const errors: string[] = [];
  const firstRows = firstByTypeId(set.jobs);
  for (const j of firstRows.values()) {
    if (j.fixedArmorType !== undefined && !armorIds.has(j.fixedArmorType))
      errors.push(`job "${j.id}" references unknown fixed armorType ${j.fixedArmorType}`);
    if (j.baseJob === undefined) continue;
    if (!jobIds.has(j.baseJob)) {
      errors.push(`job "${j.id}" references unknown base jobType ${j.baseJob}`);
      continue;
    }
    const seen = new Set<number>([j.typeId]);
    for (let at: number | undefined = j.baseJob; at !== undefined; at = firstRows.get(at)?.baseJob) {
      if (seen.has(at)) {
        errors.push(`job "${j.id}" sits on a base jobType cycle through ${at}`);
        break;
      }
      seen.add(at);
    }
  }
  return errors;
}

// The person lanes: a job's played identity, the heroes and the species name jobs, heroes and tribes
// that exist, and a hero's job plays that hero. A job folds one thing into a profession that is no folded
// job itself: a hero, an armed class every weapon row of which a good arms, or a stage and sex no other
// job folds.
function checkPeople(set: ContentSet, { jobIds, tribeIds }: IdSets): string[] {
  const errors: string[] = [];
  const heroes = firstByTypeId(set.heroes);
  const jobs = firstByTypeId(set.jobs);
  const folds = new Map<string, string>();
  const boundClasses = new Set(set.weapons.flatMap((w) => (w.goodType === undefined ? [] : [w.jobType])));
  for (const job of set.jobs) {
    const plays = job.plays;
    if (plays === undefined) continue;
    if (!jobIds.has(plays.profession))
      errors.push(`job "${job.id}" plays unknown profession jobType ${plays.profession}`);
    else if (isFolded(jobs.get(plays.profession)))
      errors.push(`job "${job.id}" plays profession jobType ${plays.profession}, which is folded`);
    if (plays.hero !== undefined && !heroes.has(plays.hero))
      errors.push(`job "${job.id}" plays unknown hero ${plays.hero}`);
    const staged = plays.stage !== undefined || plays.female === true;
    if ((plays.hero !== undefined && (staged || plays.armed === true)) || (plays.armed === true && staged))
      errors.push(`job "${job.id}" folds more than one of a hero, an armed class and a stage or sex`);
    else if (plays.armed === true && !boundClasses.has(job.typeId))
      errors.push(`job "${job.id}" is an armed class no weapon row arms with a good`);
    else if (plays.hero === undefined && plays.armed !== true) {
      const key = `${plays.profession}:${plays.stage ?? 'grown'}:${plays.female === true ? 'female' : 'male'}`;
      const held = folds.get(key);
      if (held === undefined) folds.set(key, job.id);
      else errors.push(`job "${job.id}" folds the profession, stage and sex job "${held}" folds`);
    }
  }
  for (const hero of set.heroes) {
    if (heroes.get(hero.typeId) !== hero) errors.push(`hero "${hero.id}" repeats hero ${hero.typeId}`);
    const played = jobs.get(hero.playedJob);
    if (played === undefined) errors.push(`hero "${hero.id}" is played as unknown jobType ${hero.playedJob}`);
    else if (played.plays?.hero !== hero.typeId)
      errors.push(`hero "${hero.id}" is played as job "${played.id}", which does not play him`);
  }
  const species = firstByTypeId(set.species);
  const tribes = firstByTypeId(set.tribes);
  const speciesByName = new Map<string, number>();
  for (const row of set.species) {
    if (species.get(row.typeId) !== row) errors.push(`species "${row.id}" repeats species ${row.typeId}`);
    if (speciesByName.has(row.id)) errors.push(`species "${row.id}" is named twice`);
    speciesByName.set(row.id, row.typeId);
    if (!jobIds.has(row.playedJob))
      errors.push(`species "${row.id}" is played as unknown jobType ${row.playedJob}`);
    if (!tribeIds.has(row.tribe)) errors.push(`species "${row.id}" references unknown tribe ${row.tribe}`);
    else if (tribes.get(row.tribe)?.kind !== 'monster')
      errors.push(`species "${row.id}" is of tribe ${row.tribe}, which is no monster tribe`);
    else errors.push(...speciesFormFindings(row, tribes.get(row.tribe)?.monster));
  }
  for (const t of set.tribes)
    for (const { species: name } of t.monster?.forms ?? [])
      if (!speciesByName.has(name)) errors.push(`tribe "${t.id}" plays species "${name}", which has no row`);
  return errors;
}

/** A monster species row against its tribe's form of that name: the same job and the tribe's rules. */
function speciesFormFindings(row: SpeciesType, monster: MonsterTribe | undefined): string[] {
  const form = monster?.forms.find((each) => each.species === row.id);
  if (monster === undefined || form === undefined) return [`species "${row.id}" is no form of its tribe`];
  const findings =
    form.jobType === row.playedJob
      ? []
      : [`species "${row.id}" is played as jobType ${row.playedJob}, its form as ${form.jobType}`];
  for (const rule of ['hitpoints', 'startsInAttack', 'hide'] as const)
    if (row[rule] !== monster[rule]) findings.push(`species "${row.id}" has ${rule} other than its tribe's`);
  return findings;
}

/**
 * A folded job (one whose `plays` names another profession) is what a person is played as, never what a
 * rule or a post names: a post takes a profession, a soldier's post with its weapon good beside it, and a
 * tribe's `jobEnables` and `{need,train}forjob` rows name no weapon class, stage or sex. The job a hero is
 * played as stays in the rule rows, since a hero is discovered by it.
 */
function checkFoldedJobs(set: ContentSet, { goodIds }: IdSets): string[] {
  const errors: string[] = [];
  const plays = new Map(set.jobs.map((job) => [job.typeId, job.plays]));
  const folded = (job: number): boolean => {
    const row = plays.get(job);
    return row !== undefined && row.profession !== job;
  };
  const unruled = (job: number): boolean => folded(job) && plays.get(job)?.hero === undefined;
  for (const b of set.buildings) {
    for (const post of b.workers) {
      if (folded(post.jobType)) errors.push(`building "${b.id}" posts folded jobType ${post.jobType}`);
      const good = post.weaponGood;
      if (good === undefined) continue;
      // A soldier's post names its class by a good, which must play its profession as one.
      if (!goodIds.has(good))
        errors.push(`building "${b.id}" posts a holder of unknown weapon goodType ${good}`);
      else if (!takesArms(set, post.jobType))
        errors.push(
          `building "${b.id}" posts weapon goodType ${good} beside jobType ${post.jobType}, which takes no arms`,
        );
      else if (weaponClassOf(set, post.jobType, good) === undefined)
        errors.push(
          `building "${b.id}" posts weapon goodType ${good}, which arms no class of jobType ${post.jobType}`,
        );
    }
  }
  for (const t of set.tribes) {
    for (const edge of t.jobEnables) {
      if (unruled(edge.jobType) || (edge.kind === 'job' && unruled(edge.targetId)))
        errors.push(
          `tribe "${t.id}" jobEnables-edge ${edge.jobType} -> ${edge.kind} ${edge.targetId} names a folded job`,
        );
    }
    for (const row of t.jobRequirements) {
      if (row.target === 'job' && unruled(row.targetId))
        errors.push(`tribe "${t.id}" ${row.requirement}forjob names folded jobType ${row.targetId}`);
    }
  }
  return errors;
}

function checkJobExperience(set: ContentSet, { goodIds, jobIds }: IdSets): string[] {
  const errors: string[] = [];
  for (const x of set.jobExperience) {
    if (!jobIds.has(x.jobType))
      errors.push(`jobExperience "${x.id}" references unknown jobType ${x.jobType}`);
    for (const goodType of x.goodTypes) {
      if (!goodIds.has(goodType))
        errors.push(`jobExperience "${x.id}" references unknown goodType ${goodType}`);
    }
  }
  return errors;
}

// `jobId` is not checked: a synthetic set may carry a vehicle without its `JOB_TYPE_VEHICLE_*` job. A
// passenger list may still name such an id, which is how a ship admits the vehicles it carries.
function checkVehicles(set: ContentSet, { jobIds, vehicleIds }: IdSets): string[] {
  const errors: string[] = [];
  const vehicleJobIds = new Set(set.vehicles.map((v) => v.jobId));
  for (const v of set.vehicles) {
    for (const job of v.passengerJobs) {
      if (!jobIds.has(job) && !vehicleJobIds.has(job)) {
        errors.push(`vehicle "${v.id}" admits unknown passenger jobType ${job}`);
      }
    }
    if (v.commanderJob !== undefined && !jobIds.has(v.commanderJob))
      errors.push(`vehicle "${v.id}" names unknown commander jobType ${v.commanderJob}`);
    if (v.transformVehicleType !== undefined && !vehicleIds.has(v.transformVehicleType))
      errors.push(`vehicle "${v.id}" transforms into unknown vehicleType ${v.transformVehicleType}`);
  }
  return errors;
}

function checkPersonalNames(set: ContentSet, { tribeIds }: IdSets): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const bindings = new Set<string>();
  for (const pool of set.personalNames) {
    const binding = `${pool.tribe}:${pool.sex}`;
    if (ids.has(pool.id)) errors.push(`duplicate personal name pool ${pool.id}`);
    if (bindings.has(binding)) errors.push(`duplicate personal name binding ${binding}`);
    if (!tribeIds.has(pool.tribe))
      errors.push(`personal name pool ${pool.id} references unknown tribe ${pool.tribe}`);
    if (set.animals.some((animal) => animal.tribeType === pool.tribe))
      errors.push(`personal name pool ${pool.id} references wildlife`);
    ids.add(pool.id);
    bindings.add(binding);
  }
  return errors;
}

/** A look names a known set and type, and a house record that draws the type at each of its stages. */
function checkBuildingLooks(set: ContentSet, { buildingIds, tribeIds }: IdSets): string[] {
  const errors: string[] = [];
  const setIds = new Set(set.buildingSets.map((s) => s.id));
  for (const s of set.buildingSets) {
    if (s.nation !== undefined && !tribeIds.has(s.nation))
      errors.push(`building set "${s.id}" names unknown nation tribe ${s.nation}`);
  }
  const drawKey = (tribeId: number, editName: string, level: number, typeId: number) =>
    [tribeId, editName, level, typeId].join('\u0000');
  const drawn = new Set(
    set.buildingBobs.map((row) => drawKey(row.tribeId, row.editName ?? '', row.level, row.typeId)),
  );
  for (const look of set.buildingLooks) {
    const name = `building look ${look.set}/${look.typeId}${look.variant === undefined ? '' : `#${look.variant}`}`;
    if (!setIds.has(look.set)) errors.push(`${name} names unknown set`);
    if (!buildingIds.has(look.typeId)) errors.push(`${name} names unknown buildingType`);
    const { tribeId, editName } = look.record;
    for (const level of look.stageLevels) {
      if (!drawn.has(drawKey(tribeId, editName, level, look.typeId)))
        errors.push(`${name}: record "${editName}" of tribe ${tribeId} does not draw it at level ${level}`);
    }
  }
  for (const t of set.tribes) {
    if (t.buildingSet !== undefined && !setIds.has(t.buildingSet))
      errors.push(`tribe "${t.id}" builds with unknown set "${t.buildingSet}"`);
  }
  errors.push(...upgradeTiersWithoutLook(set));
  return errors;
}

/** An upgrade raises a house to a look of the next tier in its own set, so every tier a look's type
 *  upgrades to needs a look there that is not map-only. */
function upgradeTiersWithoutLook(set: ContentSet): string[] {
  const upgradeOf = new Map(set.buildings.map((b) => [b.typeId, b.upgradeTarget]));
  const startable = new Set(
    set.buildingLooks
      .filter((look) => look.mapOnly !== true)
      .map((look) => `${look.set}\u0000${look.typeId}`),
  );
  const errors = new Set<string>();
  for (const look of set.buildingLooks) {
    const tier = upgradeOf.get(look.typeId);
    if (tier !== undefined && !startable.has(`${look.set}\u0000${tier}`))
      errors.add(`building set "${look.set}" upgrades type ${look.typeId} to ${tier} but has no look of it`);
  }
  return [...errors];
}

function checkAttackAlerts(set: ContentSet): string[] {
  const groups = new Set(set.sounds.staticGroups.map((group) => group.name));
  return set.sounds.attackAlerts
    .filter((voice) => !groups.has(voice.group))
    .map((voice) => `attack alert ${voice.tribe}/${voice.front} names unknown sound group "${voice.group}"`);
}
