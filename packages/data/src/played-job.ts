import type { PersonStage } from './catalog/person-identities.js';
import type { JobPlays } from './schema/index.js';

/** What a person is, as the job it is played as is resolved from: its tribe, its profession (null for a
 *  monster), the good in its weapon slot, and what folds into the job besides. */
export interface PersonView {
  readonly tribe: number;
  readonly jobType: number | null;
  readonly weaponGood?: number | undefined;
  readonly stage?: PersonStage | undefined;
  readonly female?: boolean | undefined;
  readonly hero?: number | undefined;
  readonly species?: number | undefined;
}

/** The content rows {@link playedJob} reads, as structural picks so a parsed set and a raw IR qualify. */
export interface PlayedJobRows {
  readonly jobs: readonly { readonly typeId: number; readonly plays?: JobPlays | undefined }[];
  readonly heroes: readonly {
    readonly typeId: number;
    readonly playedJob: number;
    readonly female?: true | undefined;
  }[];
  readonly species: readonly { readonly typeId: number; readonly playedJob: number }[];
  readonly weapons: readonly {
    readonly tribeType?: number | undefined;
    readonly typeId: number;
    readonly jobType?: number | undefined;
    readonly goodType?: number | undefined;
  }[];
}

/** An armed class with the profession it belongs to and the weapon good a person of it holds. */
export interface ArmedClass {
  readonly profession: number;
  readonly weaponGood: number;
}

/** A profession at a stage of life before grown, or a woman's: what a staged job folds in. */
interface StagedPerson {
  readonly profession: number;
  readonly stage?: PersonStage;
  readonly female?: true;
}

/** The hero profession and the hero a hero's job folds in. */
export interface HeroPerson {
  readonly profession: number;
  /** `heroes[].typeId` of the hero. */
  readonly hero: number;
}

/** What the job a person holds is folded from: its profession, its stage and sex, the hero it is, and
 *  for a monster, which holds no profession, its species. A soldier's weapon is no part of it. */
export interface PersonJobView {
  readonly jobType: number | null;
  readonly stage?: PersonStage | undefined;
  readonly female?: boolean | undefined;
  readonly hero?: number | undefined;
  /** `species[].typeId` of a monster. */
  readonly species?: number | undefined;
}

interface PlayedJobIndex {
  /** The profession each job a person is played as folds into, a profession's own job included. */
  readonly professionOfJob: ReadonlyMap<number, number>;
  readonly heroJob: ReadonlyMap<number, number>;
  /** The professions a hero folds into the job he is played as. */
  readonly heroProfessions: ReadonlySet<number>;
  /** Each job a hero is played as, with the profession and hero it folds. */
  readonly heroOfJob: ReadonlyMap<number, HeroPerson>;
  /** The heroes the content plays as women. */
  readonly heroines: ReadonlySet<number>;
  readonly speciesJob: ReadonlyMap<number, number>;
  /** The job a profession's stage and sex fold into, by {@link foldKey}. */
  readonly folded: ReadonlyMap<number, number>;
  /** The professions a stage or a sex folds into another job of. */
  readonly foldingProfessions: ReadonlySet<number>;
  /** Each job a profession's stage or sex folds into, with what it folds. */
  readonly staged: ReadonlyMap<number, StagedPerson>;
  /** The armed class each weapon good plays, by tribe then good: the class of the good's first row in
   *  file order, as taking the good up at a store reads it; absent when that row arms no class. */
  readonly classByGood: ReadonlyMap<number, ReadonlyMap<number, number>>;
  /** The profession each armed class belongs to. */
  readonly classProfession: ReadonlyMap<number, number>;
  /** The professions an armed class belongs to. */
  readonly armedProfessions: ReadonlySet<number>;
  /** Each armed class with its weapon good, by tribe then class: the good of its first row in file order. */
  readonly armedByClass: ReadonlyMap<number, ReadonlyMap<number, ArmedClass>>;
  /** Each armed class with its weapon good of whatever tribe: the good of its first row in file order. */
  readonly anyArmedByClass: ReadonlyMap<number, ArmedClass>;
  /** The armed class each weapon good plays of whatever tribe: the class of the good's first row in file
   *  order; absent when that row arms no class. */
  readonly anyClassByGood: ReadonlyMap<number, number>;
}

const STAGE_INDEX: Readonly<Record<PersonStage, number>> = { baby: 1, child: 2 };
/** The fold keys a profession spans: three stages (grown, baby, child) by two sexes. */
const FOLDS_PER_PROFESSION = 6;
const SEXES = 2;

function foldKey(profession: number, stage: PersonStage | undefined, female: boolean): number {
  const stageIndex = stage === undefined ? 0 : STAGE_INDEX[stage];
  return profession * FOLDS_PER_PROFESSION + stageIndex * SEXES + (female ? 1 : 0);
}

const indexes = new WeakMap<PlayedJobRows, PlayedJobIndex>();
/** The rows asked last and their index, so the per-settler reads of one world skip the weak-map lookup.
 *  The strong references keep that set alive until another is asked. */
let lastRows: PlayedJobRows | undefined;
let lastIndex: PlayedJobIndex | undefined;

function inner<K, V>(outer: Map<number, Map<K, V>>, key: number): Map<K, V> {
  let held = outer.get(key);
  if (held === undefined) {
    held = new Map();
    outer.set(key, held);
  }
  return held;
}

/** `byTribe` without the keys whose value is undefined. */
function definedOnly(
  byTribe: ReadonlyMap<number, ReadonlyMap<number, number | undefined>>,
): Map<number, Map<number, number>> {
  const out = new Map<number, Map<number, number>>();
  for (const [tribe, byKey] of byTribe) {
    for (const [key, value] of byKey) if (value !== undefined) inner(out, tribe).set(key, value);
  }
  return out;
}

function indexOf(rows: PlayedJobRows): PlayedJobIndex {
  if (rows === lastRows && lastIndex !== undefined) return lastIndex;
  const held = indexes.get(rows) ?? buildIndex(rows);
  lastRows = rows;
  lastIndex = held;
  return held;
}

function buildIndex(rows: PlayedJobRows): PlayedJobIndex {
  const folded = new Map<number, number>();
  const staged = new Map<number, StagedPerson>();
  const classProfession = new Map<number, number>();
  const heroOfJob = new Map<number, HeroPerson>();
  for (const job of rows.jobs) {
    const plays = job.plays;
    if (plays === undefined) continue;
    if (plays.hero !== undefined) {
      heroOfJob.set(job.typeId, { profession: plays.profession, hero: plays.hero });
      continue;
    }
    if (plays.armed === true) {
      classProfession.set(job.typeId, plays.profession);
      continue;
    }
    const { profession, stage } = plays;
    const female = plays.female === true;
    folded.set(foldKey(profession, stage, female), job.typeId);
    if (stage !== undefined || female)
      staged.set(job.typeId, {
        profession,
        ...(stage === undefined ? {} : { stage }),
        ...(female ? { female: true } : {}),
      });
  }
  // The first row of each (tribe, good) and of each (tribe, class) decides, whatever it arms.
  const firstOfGood = new Map<number, Map<number, number | undefined>>();
  const firstOfClass = new Map<number, Map<number, number | undefined>>();
  const firstOfClassAnywhere = new Map<number, number | undefined>();
  const firstOfGoodAnywhere = new Map<number, number | undefined>();
  for (const row of rows.weapons) {
    const armed = row.jobType !== undefined && classProfession.has(row.jobType) ? row.jobType : undefined;
    if (armed !== undefined && !firstOfClassAnywhere.has(armed))
      firstOfClassAnywhere.set(armed, row.goodType);
    if (row.goodType !== undefined && !firstOfGoodAnywhere.has(row.goodType))
      firstOfGoodAnywhere.set(row.goodType, armed);
    if (row.tribeType === undefined) continue;
    const goods = inner(firstOfGood, row.tribeType);
    if (row.goodType !== undefined && !goods.has(row.goodType)) goods.set(row.goodType, armed);
    const classes = inner(firstOfClass, row.tribeType);
    if (armed !== undefined && !classes.has(armed)) classes.set(armed, row.goodType);
  }
  const classByGood = definedOnly(firstOfGood);
  // Built once, so a lookup hands out the shared row rather than a fresh one.
  const armedClass = (job: number, weaponGood: number | undefined): ArmedClass | undefined => {
    const profession = classProfession.get(job);
    return profession === undefined || weaponGood === undefined ? undefined : { profession, weaponGood };
  };
  const armedByClass = new Map<number, Map<number, ArmedClass>>();
  for (const [tribe, byClass] of firstOfClass) {
    for (const [job, good] of byClass) {
      const armed = armedClass(job, good);
      if (armed !== undefined) inner(armedByClass, tribe).set(job, armed);
    }
  }
  const anyArmedByClass = new Map<number, ArmedClass>();
  for (const [job, good] of firstOfClassAnywhere) {
    const armed = armedClass(job, good);
    if (armed !== undefined) anyArmedByClass.set(job, armed);
  }
  const index: PlayedJobIndex = {
    professionOfJob: new Map(
      rows.jobs.flatMap((job) =>
        job.plays === undefined ? [] : [[job.typeId, job.plays.profession] as const],
      ),
    ),
    heroJob: new Map(rows.heroes.map((hero) => [hero.typeId, hero.playedJob])),
    heroProfessions: new Set([...heroOfJob.values()].map((person) => person.profession)),
    heroOfJob,
    heroines: new Set(rows.heroes.flatMap((hero) => (hero.female === true ? [hero.typeId] : []))),
    speciesJob: new Map(rows.species.map((species) => [species.typeId, species.playedJob])),
    folded,
    foldingProfessions: new Set([...staged.values()].map((person) => person.profession)),
    staged,
    classByGood,
    classProfession,
    armedProfessions: new Set(classProfession.values()),
    armedByClass,
    anyArmedByClass,
    anyClassByGood: new Map(
      [...firstOfGoodAnywhere].flatMap(([good, job]) => (job === undefined ? [] : [[good, job] as const])),
    ),
  };
  indexes.set(rows, index);
  return index;
}

/** The profession `job` folds into: a weapon class's, a stage's or sex's and a hero's job the profession
 *  a person played as it holds; any other job is its own. */
export function professionOfJob(rows: PlayedJobRows, job: number): number {
  return indexOf(rows).professionOfJob.get(job) ?? job;
}

/** Whether `job` is folded: a job a person is played as and never holds, since it folds into another
 *  profession. A folded id is no profession, so nothing makes, posts or rules a person by it. */
export function isFoldedJob(rows: PlayedJobRows, job: number): boolean {
  return professionOfJob(rows, job) !== job;
}

/**
 * What {@link foldPerson} reads off a person beside his tribe and profession, each only when his
 * profession folds it in, so a hot caller reads nothing it does not need and allocates nothing.
 */
export interface PersonReads<Of> {
  /** The good in his weapon slot. */
  weaponGood(of: Of): number | undefined;
  stage(of: Of): PersonStage | undefined;
  female(of: Of): boolean;
  /** `heroes[].typeId` of the hero he is. */
  hero(of: Of): number | undefined;
  /** `species[].typeId` of a monster. */
  species(of: Of): number | undefined;
}

/**
 * The job the content plays a person of `tribe` and `profession` as, `of` read through `reads`: a monster,
 * who holds no profession, as its species'; a hero as his hero's; a civilian as the job of his stage and
 * sex; with `armed`, a soldier as the class the good in his weapon slot arms; anyone else as his
 * profession. Without `armed` it is the job he holds, which no weapon class splits. A hero the content does
 * not know is played as the hero profession. Null for a person of no profession and no species the content
 * plays. The one fold every reader of a person's job goes through.
 */
export function foldPerson<Of>(
  rows: PlayedJobRows,
  reads: PersonReads<Of>,
  of: Of,
  tribe: number,
  profession: number | null,
  armed: boolean,
): number | null {
  const index = indexOf(rows);
  if (profession === null) {
    const species = reads.species(of);
    return species === undefined ? null : (index.speciesJob.get(species) ?? null);
  }
  if (index.heroProfessions.has(profession)) {
    const hero = reads.hero(of);
    return hero === undefined ? profession : (index.heroJob.get(hero) ?? profession);
  }
  if (index.foldingProfessions.has(profession))
    return index.folded.get(foldKey(profession, reads.stage(of), reads.female(of))) ?? profession;
  if (!armed || !index.armedProfessions.has(profession)) return profession;
  const good = reads.weaponGood(of);
  const armedClass = good === undefined ? undefined : index.classByGood.get(tribe)?.get(good);
  return armedClass !== undefined && index.classProfession.get(armedClass) === profession
    ? armedClass
    : profession;
}

/** {@link PersonReads} of a {@link PersonView}, whose fields hold what they read. */
const VIEW_READS: PersonReads<PersonJobView & Pick<PersonView, 'weaponGood'>> = {
  weaponGood: (who) => who.weaponGood,
  stage: (who) => who.stage,
  female: (who) => who.female === true,
  hero: (who) => who.hero,
  species: (who) => who.species,
};

/**
 * The job the content plays `who` as ({@link foldPerson}): a monster its species', a hero his own, a
 * civilian the job of its stage and sex, a soldier the class the good in his weapon slot arms; otherwise its
 * profession. Null for a person of no profession and no species the content plays.
 */
export function playedJob(rows: PlayedJobRows, who: PersonView): number | null {
  return foldPerson(rows, VIEW_READS, who, who.tribe, who.jobType, true);
}

/**
 * The job a person of `profession` is at `stage` and of the sex `female` says: the job the content folds
 * them into (a woman's, a girl's, a boy's or a baby's for the civilian), else the profession's own.
 * {@link foldPerson}'s civilian step alone, for a caller that names the stage and sex rather than a person.
 */
export function personJob(
  rows: PlayedJobRows,
  profession: number,
  stage: PersonStage | undefined,
  female: boolean,
): number {
  return indexOf(rows).folded.get(foldKey(profession, stage, female)) ?? profession;
}

/** Whether a stage or a sex folds `profession` into another job: a caller may skip reading them for any
 *  other profession, whose {@link personJob} is its own. */
export function foldsPerson(rows: PlayedJobRows, profession: number | null): boolean {
  return profession !== null && indexOf(rows).foldingProfessions.has(profession);
}

/** The tribe {@link foldPerson} reads no class by: a fold without arms reads no tribe. */
const ANY_TRIBE = 0;

/**
 * The job the person `who` holds ({@link foldPerson} without arms): a monster's the job its species is
 * played as, a hero's the job his hero is played as, a civilian's the job of its stage and sex, anyone
 * else's the profession itself, a soldier's without the class his weapon plays him as. Null for a person
 * of no profession and no species the content plays.
 */
export function personJobOfView(rows: PlayedJobRows, who: PersonJobView): number | null {
  return foldPerson(rows, VIEW_READS, who, ANY_TRIBE, who.jobType, false);
}

/** The job species `species` (`species[].typeId`) is played as, or undefined for a species the content
 *  does not know. */
export function speciesJob(rows: PlayedJobRows, species: number): number | undefined {
  return indexOf(rows).speciesJob.get(species);
}

/** Whether `profession` is the hero profession, which the hero a person is folds into the job he is played
 *  as: a caller may skip reading the hero for any other profession. */
export function foldsHero(rows: PlayedJobRows, profession: number | null): boolean {
  return profession !== null && indexOf(rows).heroProfessions.has(profession);
}

/** The job hero `hero` (`heroes[].typeId`) is played as, or undefined for a hero the content does not know. */
export function heroJob(rows: PlayedJobRows, hero: number): number | undefined {
  return indexOf(rows).heroJob.get(hero);
}

/** The hero profession and the hero `job` folds when it is a job a hero is played as, the hero
 *  profession's own included; undefined for every other job. */
export function heroPersonOf(rows: PlayedJobRows, job: number | null): HeroPerson | undefined {
  return job === null ? undefined : indexOf(rows).heroOfJob.get(job);
}

/** Whether the content plays hero `hero` as a woman. */
export function isHeroine(rows: PlayedJobRows, hero: number): boolean {
  return indexOf(rows).heroines.has(hero);
}

/**
 * The armed class a person of `tribe` and `profession` is played as by the good in his weapon slot.
 * Undefined when it arms no class of his profession. {@link playedJob}'s soldier step, taking numbers so a
 * hot caller allocates nothing.
 */
export function armedJob(
  rows: PlayedJobRows,
  tribe: number,
  profession: number,
  weaponGood: number | undefined,
): number | undefined {
  const index = indexOf(rows);
  const armedClass = weaponGood === undefined ? undefined : index.classByGood.get(tribe)?.get(weaponGood);
  return armedClass !== undefined && index.classProfession.get(armedClass) === profession
    ? armedClass
    : undefined;
}

/** Whether a person of profession `jobType` is played as an armed class by the weapon good he holds. */
export function takesArms(rows: PlayedJobRows, jobType: number | null): boolean {
  return jobType !== null && indexOf(rows).armedProfessions.has(jobType);
}

/** Whether `job` is an armed class: a job a person of an armed profession is played as by his weapon. */
export function isArmedClass(rows: PlayedJobRows, job: number): boolean {
  return indexOf(rows).classProfession.has(job);
}

/** The armed class `weaponGood` plays `profession` as, of whatever tribe: the class of the good's first
 *  row in file order. Undefined when that row arms no class of `profession`. What a post, a script line
 *  and a siege slot name a class by, so a tribe arming the class with another good still matches it. */
export function weaponClassOf(
  rows: PlayedJobRows,
  profession: number,
  weaponGood: number,
): number | undefined {
  const index = indexOf(rows);
  const armed = index.anyClassByGood.get(weaponGood);
  return armed !== undefined && index.classProfession.get(armed) === profession ? armed : undefined;
}

/** The profession and weapon good a person of `tribe` played as `job` holds when `job` is an armed
 *  class; undefined for any other job, and for a class no weapon good of the tribe arms. Without a tribe,
 *  the good of the class's first row in file order, as a building's post of the class takes it. */
export function armedClassOf(
  rows: PlayedJobRows,
  tribe: number | undefined,
  job: number,
): ArmedClass | undefined {
  const index = indexOf(rows);
  return tribe === undefined ? index.anyArmedByClass.get(job) : index.armedByClass.get(tribe)?.get(job);
}

/** A building's worker post: the profession it takes, and for a soldier's post the weapon good its holder
 *  fights with. */
export interface WorkerPostView {
  readonly jobType: number;
  readonly weaponGood?: number | undefined;
}

/** The job the holder of `post` is played as: the armed class its weapon good plays its profession as (the
 *  good's first row in file order, of whatever tribe), else its profession. A reader that names or groups a
 *  post as its holders are drawn reads this. */
export function postPlayedJob(rows: PlayedJobRows, post: WorkerPostView): number {
  if (post.weaponGood === undefined) return post.jobType;
  return weaponClassOf(rows, post.jobType, post.weaponGood) ?? post.jobType;
}

/** `building` with each worker post as the job its holders are drawn as ({@link postPlayedJob}): a tower's
 *  archer post as the class its bow plays, which a reader matching a settler's played job compares. */
export function withPlayedPosts<B extends { readonly workers: readonly WorkerPostView[] }>(
  rows: PlayedJobRows,
  building: B,
): B {
  if (building.workers.every((post) => post.weaponGood === undefined)) return building;
  return {
    ...building,
    workers: building.workers.map((post) => {
      const { weaponGood: _weaponGood, ...rest } = post;
      return { ...rest, jobType: postPlayedJob(rows, post) };
    }),
  };
}
