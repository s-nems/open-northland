import type { PersonStage } from './catalog/person-identities.js';
import type { JobPlays } from './schema/index.js';

/** What a person is, as the job it is played as is resolved from: its tribe, its profession (null for a
 *  monster), the weapon row it wields, and what folds into the job besides. */
export interface PersonView {
  readonly tribe: number;
  readonly jobType: number | null;
  readonly weaponTypeId?: number | undefined;
  readonly stage?: PersonStage | undefined;
  readonly female?: boolean | undefined;
  readonly hero?: number | undefined;
  readonly species?: number | undefined;
}

/** The content rows {@link playedJob} reads, as structural picks so a parsed set and a raw IR qualify. */
export interface PlayedJobRows {
  readonly jobs: readonly { readonly typeId: number; readonly plays?: JobPlays | undefined }[];
  readonly heroes: readonly { readonly typeId: number; readonly playedJob: number }[];
  readonly species: readonly { readonly typeId: number; readonly playedJob: number }[];
  readonly weapons: readonly {
    readonly tribeType?: number | undefined;
    readonly typeId: number;
    readonly jobType?: number | undefined;
  }[];
}

interface PlayedJobIndex {
  readonly heroJob: ReadonlyMap<number, number>;
  readonly speciesJob: ReadonlyMap<number, number>;
  /** The job a profession's stage and sex fold into, by {@link foldKey}. */
  readonly folded: ReadonlyMap<number, number>;
  /** The armed class each worn weapon row plays, by tribe then row; the last row in file order wins, as
   *  the combat weapon does. */
  readonly classByWeapon: ReadonlyMap<number, ReadonlyMap<number, number>>;
  /** The profession each armed class belongs to. */
  readonly classProfession: ReadonlyMap<number, number>;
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

function indexOf(rows: PlayedJobRows): PlayedJobIndex {
  const held = indexes.get(rows);
  if (held !== undefined) return held;
  const folded = new Map<number, number>();
  const classProfession = new Map<number, number>();
  for (const job of rows.jobs) {
    const plays = job.plays;
    if (plays === undefined || plays.hero !== undefined) continue;
    if (plays.armed === true) classProfession.set(job.typeId, plays.profession);
    else folded.set(foldKey(plays.profession, plays.stage, plays.female === true), job.typeId);
  }
  const classByWeapon = new Map<number, Map<number, number>>();
  for (const row of rows.weapons) {
    if (row.tribeType === undefined) continue;
    let byRow = classByWeapon.get(row.tribeType);
    if (byRow === undefined) {
      byRow = new Map();
      classByWeapon.set(row.tribeType, byRow);
    }
    if (row.jobType !== undefined && classProfession.has(row.jobType)) byRow.set(row.typeId, row.jobType);
    else byRow.delete(row.typeId);
  }
  const index: PlayedJobIndex = {
    heroJob: new Map(rows.heroes.map((hero) => [hero.typeId, hero.playedJob])),
    speciesJob: new Map(rows.species.map((species) => [species.typeId, species.playedJob])),
    folded,
    classByWeapon,
    classProfession,
  };
  indexes.set(rows, index);
  return index;
}

/**
 * The job the content plays `who` as: a monster its species', a hero his own, a soldier the class his
 * worn weapon row names, a civilian the job of its stage and sex; otherwise its profession. Null for a
 * person without a profession and for a species or hero the content does not know.
 */
export function playedJob(rows: PlayedJobRows, who: PersonView): number | null {
  const index = indexOf(rows);
  if (who.species !== undefined) return index.speciesJob.get(who.species) ?? null;
  if (who.hero !== undefined) return index.heroJob.get(who.hero) ?? null;
  const profession = who.jobType;
  if (profession === null) return null;
  if (who.weaponTypeId !== undefined) {
    const armedClass = index.classByWeapon.get(who.tribe)?.get(who.weaponTypeId);
    if (armedClass !== undefined && index.classProfession.get(armedClass) === profession) return armedClass;
  }
  return index.folded.get(foldKey(profession, who.stage, who.female === true)) ?? profession;
}
