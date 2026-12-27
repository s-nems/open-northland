import {
  type BuildingFootprint,
  type GfxInHouseProgram,
  inheritedAtomicBinding,
  UNLOADED_GOOD_TYPE,
  wallTakesOwnerPalette,
} from '@open-northland/data';
import type { InHouseProgramLookup, SpriteAtlas } from '@open-northland/render';
import { ATTACK_ATOMIC } from '../catalog/atomics.js';
import { canonicalJobType } from '../catalog/ids/index.js';
import { JOB_CIVILIST } from '../catalog/jobs.js';
import { PLAYER_COLOR_COUNT } from '../catalog/roster.js';
import { playerWallRows } from '../map/palisade-rows.js';
import type { GoodRef } from '../settler-gfx/index.js';
import type { BobSeqRow, ContentIr, LandscapeGfxRow } from './rows.js';

/** The served `/bobs/` atlas stem (`<bmd-basename-minus-.bmd>.<palette>`, the pipeline's naming) for a
 *  landscape gfx / building bob record, or `undefined` when it names no body bob or palette. */
export function servedAtlasStem(record: {
  readonly bmd?: string | undefined;
  readonly paletteName?: string | undefined;
}): string | undefined {
  const bmd = record.bmd;
  if (bmd === undefined || bmd.trim() === '') return undefined;
  if (record.paletteName === undefined || record.paletteName.trim() === '') return undefined;
  return `${bmdAtlasBase(bmd)}.${record.paletteName}`;
}

/** The served stem of `bmd` baked through team-colour slot `player`'s full palette (the pipeline's
 *  `<bmd-basename>.player_NN`), the look of a bob the original draws in its owner's palette. */
export function playerPaletteAtlasStem(bmd: string, player: number): string {
  return `${bmdAtlasBase(bmd)}.player_${String(player).padStart(2, '0')}`;
}

/** The bob set a served atlas stem (`<bob set>.<palette>`) recolours. */
export function bobSetOf(stem: string): string {
  const dot = stem.indexOf('.');
  return dot < 0 ? stem : stem.slice(0, dot);
}

/** The bob set a `bmd` path names: the stem every palette of its served atlases shares. */
export function bmdAtlasBase(bmd: string): string {
  return bmd.slice(bmd.lastIndexOf('/') + 1).replace(/\.bmd$/i, '');
}

/** Whether a record draws as flat ground decor, below every entity: it carries no
 *  `LogicWalkBlockArea`, so it stands on no ground of its own (waves, grass, flowers, mine stains). */
export function drawsAsFlatDecor(record: Pick<LandscapeGfxRow, 'walkBlockAreas'>): boolean {
  return (record.walkBlockAreas ?? []).length === 0;
}

/** The `[landscapetype]` ids carrying one of `names`, so a rule names a logic type and hardcodes no id. */
export function landscapeTypeIdsNamed(
  landscape: ContentIr['landscape'],
  names: ReadonlySet<string>,
): ReadonlySet<number> {
  const ids = new Set<number>();
  for (const type of landscape ?? []) {
    if (type.typeId !== undefined && type.name !== undefined && names.has(type.name)) ids.add(type.typeId);
  }
  return ids;
}

/** Whether a record draws in the still-landscape pass, under every entity: `GfxStatic`, which the
 *  original sets only on records whose sprite stays inside their own blocked area (rocks, mine mouths,
 *  ruins, bridge decks), so nothing can stand behind one and whatever stands on one paints over it. */
export function drawsInGroundPass(record: Pick<LandscapeGfxRow, 'isStatic'>): boolean {
  return record.isStatic === true;
}

/**
 * Whether a placed record plays its frames once and then rests as its `GfxTransition 13` stage-end record
 * (a falling tree lying down as a trunk, a falling skeleton as bones). The clip's length times the
 * stage. The `transition 13` lines of `landscapetypes.ini`'s `tree falling` and `skeleton_falling` end on
 * 9 and 12 (readable data, the field otherwise undecoded): the 9-frame trees and the skeletons match it,
 * the 7- and 8-frame trees run a tick or two short (approximation). So only a non-looping record with
 * more than one frame plays: `cadaver_skeleton`'s one-frame bones end on 100 instead, a stage the sim
 * would have to clock before they give way to grass, and stay drawn as themselves.
 */
export function playsOnceThenRests(record: {
  readonly stageEndTarget?: number | undefined;
  readonly loopAnimation?: boolean | undefined;
  readonly isStatic?: boolean | undefined;
  readonly frames?: readonly { readonly bobIds: readonly number[] }[] | undefined;
}): boolean {
  return (
    record.stageEndTarget !== undefined &&
    record.loopAnimation !== true &&
    record.isStatic !== true &&
    (record.frames ?? []).some((list) => list.bobIds.length > 1)
  );
}

/** Whether a record loops each state's frame list while it stands: `GfxLoopAnimation` set and not
 *  `GfxStatic`. */
export function loopsFrames(record: Pick<LandscapeGfxRow, 'loopAnimation' | 'isStatic'>): boolean {
  return record.loopAnimation === true && record.isStatic !== true;
}

/** What was read of a content document, by the document and a key: a boot asks the same joins of every
 *  look of every people, and the page keeps one document. */
type ByIr<Key, Value> = WeakMap<ContentIr, Map<Key, Value>>;

/** The value of `key` in `kept`, read once per document. */
function heldOf<Key, Value>(
  kept: ByIr<Key, Value>,
  ir: ContentIr,
  key: Key,
  read: (ir: ContentIr, key: Key) => Value,
): Value {
  let byKey = kept.get(ir);
  if (byKey === undefined) {
    byKey = new Map();
    kept.set(ir, byKey);
  }
  let value = byKey.get(key);
  if (value === undefined) {
    value = read(ir, key);
    byKey.set(key, value);
  }
  return value;
}

/** {@link landscapeRecordsByName} of each content set asked: a boot asks once per building look. */
const recordsByNameOf = new WeakMap<ContentIr, ReadonlyMap<string, LandscapeGfxRow>>();

/** The `landscapeGfx` rows by `EditName`, the key a map's `objects` lane joins on; the first row of a
 *  repeated name wins. */
export function landscapeRecordsByName(ir: ContentIr): ReadonlyMap<string, LandscapeGfxRow> {
  const kept = recordsByNameOf.get(ir);
  if (kept !== undefined) return kept;
  const byName = new Map<string, LandscapeGfxRow>();
  for (const row of ir.landscapeGfx ?? []) {
    if (row.editName !== undefined && !byName.has(row.editName)) byName.set(row.editName, row);
  }
  recordsByNameOf.set(ir, byName);
  return byName;
}

/** The served `/bobs/` stem of a shadow `.bmd`'s atlas (`<shadow-basename-minus-.bmd>.shadow`, the
 *  pipeline's palette-less shadow naming), or `undefined` for an absent/blank reference. */
export function servedShadowStem(shadowBmd: string | undefined): string | undefined {
  if (shadowBmd === undefined || shadowBmd.trim() === '') return undefined;
  return `${shadowBmd.slice(shadowBmd.lastIndexOf('/') + 1).replace(/\.bmd$/i, '')}.shadow`;
}

/** The extracted building ground footprints from the served IR, by typeId: each type's first look outside
 *  maps in pack order (the first nation's set leads); empty when the IR is absent or carries no looks. */
export function buildingFootprints(ir: ContentIr | null): Map<number, BuildingFootprint> {
  const out = new Map<number, BuildingFootprint>();
  for (const look of ir?.buildingLooks ?? []) {
    if (look.mapOnly !== true && look.footprint !== undefined && !out.has(look.typeId))
      out.set(look.typeId, look.footprint);
  }
  return out;
}

/**
 * The served body-atlas stem → shadow-atlas stem join, from every IR row pairing a body `.bmd` with a
 * shadow `.bmd` (`GfxBobLibs` second value). Loading a body layer with its entry attaches the shadow twin
 * drawn under each bob. First-wins on a repeated stem: the recolours of one `.bmd` share its shadow set.
 *
 * Character bodies are absent: they load under a palette no record names (the recolourable `indexed`
 * atlas), and the sheet they feed keeps no shadow lane, so the per-job look carries their twin stem
 * itself.
 */
export function shadowStemsByAtlasStem(ir: ContentIr | null): Map<string, string> {
  const map = new Map<string, string>();
  const put = (stem: string | undefined, shadowBmd: string | undefined): void => {
    const shadowStem = servedShadowStem(shadowBmd);
    if (stem !== undefined && shadowStem !== undefined && !map.has(stem)) map.set(stem, shadowStem);
  };
  const walls = playerWallRows(ir);
  for (const row of ir?.landscapeGfx ?? []) {
    put(servedAtlasStem(row), row.shadowBmd);
    const wall = walls.get(row.logicType);
    if (wall !== undefined && wallTakesOwnerPalette(wall) && row.bmd !== undefined) {
      for (let p = 0; p < PLAYER_COLOR_COUNT; p++) put(playerPaletteAtlasStem(row.bmd, p), row.shadowBmd);
    }
  }
  for (const row of ir?.buildingBobs ?? []) put(servedAtlasStem(row), row.shadowBmd);
  return map;
}

/** The `[bobseq]` rows of one imagelib in the served IR, indexed by verbatim sequence name. */
export function sequencesFor(ir: ContentIr | null, imagelib: string): Map<string, BobSeqRow> {
  const byName = new Map<string, BobSeqRow>();
  const set = (ir?.bobSequences ?? []).find((s) => s.imagelib === imagelib);
  for (const seq of set?.sequences ?? []) byName.set(seq.name, seq);
  return byName;
}

/**
 * Every human `[bobseq]` row by name, across all the `cr_hum_*` body tables. A tribe's `[gfxanimatomic]`
 * records name sequences that live in another body's table - only the viking soldier body ships a table
 * of its own, and the other civilizations' rank-and-file bodies play from it - and no name is defined twice
 * with a different range. A body plays only its own layout's names - see {@link bodySequences}.
 */
export function humanSequences(ir: ContentIr | null): Map<string, BobSeqRow> {
  const byName = new Map<string, BobSeqRow>();
  for (const set of ir?.bobSequences ?? []) {
    if (!set.imagelib.startsWith(HUMAN_IMAGELIB_PREFIX)) continue;
    for (const seq of set.sequences ?? []) {
      if (!byName.has(seq.name)) byName.set(seq.name, seq);
    }
  }
  return byName;
}

/** The `cr_hum_*` bob sets: the human body/head libraries, as opposed to the animal and vehicle ones. */
const HUMAN_IMAGELIB_PREFIX = 'cr_hum_';

/**
 * The rows a human body plays, by name: the `[bobseq]` table its bob pool is laid out by, plus the clips
 * the records of a job it is drawn for name, cut to the {@link playableSequences} it draws. That table is
 * the body's own, or for a body shipping none the one whose drawn clips cover most of its frames - every
 * non-viking soldier body follows the viking soldier's. Another table's names address other clips at the
 * same bob ids, so one binds only by its own job's word: the werewolf's attack record names the
 * weresnake's clip over its own fight, while the civilian pray a soldier reaches through its base job lands
 * on the soldier body's longbow walk, and the civilian walk on its shortbow sleep.
 */
export function bodySequences(
  ir: ContentIr | null,
  bodyBmd: string,
  atlas: SpriteAtlas,
): Map<string, BobSeqRow> {
  const tables = (ir?.bobSequences ?? []).filter((set) => set.imagelib.startsWith(HUMAN_IMAGELIB_PREFIX));
  let table = tables.find((set) => set.imagelib === `${bodyBmd}.bmd`);
  if (table === undefined) {
    let bestCover = 0;
    for (const set of tables) {
      const cover = drawnCover(set.sequences ?? [], atlas);
      if (cover > bestCover) {
        bestCover = cover;
        table = set;
      }
    }
  }
  const rows = new Map((table?.sequences ?? []).map((row) => [row.name, row]));
  const everyRow = humanSequences(ir);
  for (const name of clipsNamedForBody(ir, bodyBmd)) {
    const row = everyRow.get(name);
    if (row !== undefined && !rows.has(name)) rows.set(name, row);
  }
  return playableSequences(rows, atlas);
}

/** The body clips the `[gfxanimatomic]` and `[gfxwalkatomic]` records of each `(tribe, job)` whose
 *  `[jobbasegraphics]` record draws `bodyBmd` name. */
function clipsNamedForBody(ir: ContentIr | null, bodyBmd: string): Set<string> {
  const drawnFor = new Set(
    (ir?.jobGraphics ?? [])
      .filter((row) => row.body.slice(row.body.lastIndexOf('/') + 1) === `${bodyBmd}.bmd`)
      .map((row) => `${row.tribe}/${row.job}`),
  );
  const names = new Set<string>();
  for (const row of [...(ir?.gfxAtomics ?? []), ...(ir?.gfxWalkAtomics ?? [])]) {
    if (row.bodySeq !== undefined && drawnFor.has(`${row.tribe}/${row.job}`)) names.add(row.bodySeq);
  }
  return names;
}

/** How many bob ids the rows of `rows` that `atlas` draws in full cover. */
function drawnCover(rows: readonly BobSeqRow[], atlas: SpriteAtlas): number {
  const covered = new Set<number>();
  for (const row of rows) {
    if (row.length <= 0 || !drawsEveryFrame(atlas, row)) continue;
    for (let bob = row.start; bob < row.start + row.length; bob++) covered.add(bob);
  }
  return covered.size;
}

/**
 * The sequences of `seqByName` that `atlas` can actually draw: every frame of the run must be a bob with
 * pixels. Dropping the rest is what lets a binding fall back to a gait the body does draw instead of
 * resolving a blank frame, which the renderer draws as the missing-sprite placeholder: the shorter
 * non-viking bodies lose clips such as some per-good carry gaits, which then walk the plain gait carrying
 * nothing visible.
 */
export function playableSequences(
  seqByName: ReadonlyMap<string, BobSeqRow>,
  atlas: SpriteAtlas,
): Map<string, BobSeqRow> {
  const out = new Map<string, BobSeqRow>();
  for (const [name, row] of seqByName) {
    if (row.length > 0 && drawsEveryFrame(atlas, row)) out.set(name, row);
  }
  return out;
}

function drawsEveryFrame(atlas: SpriteAtlas, row: BobSeqRow): boolean {
  for (let bob = row.start; bob < row.start + row.length; bob++) {
    const frame = atlas.frames.get(bob);
    if (frame === undefined || frame.width === 0 || frame.height === 0) return false;
  }
  return true;
}

/** The `gfxanimmode` value marking a body's looping base wait. */
export const GFX_ANIM_MODE_LOOP = 1;

/** One `[gfxanimatomic]` record's playable payload: the per-`<dir>` frame lists plus its `gfxanimmode`. */
export interface GfxAtomicProgram {
  readonly dirFrames: readonly (readonly number[])[];
  readonly mode?: number;
  /** The `length` of the `atomicanimations.ini` clip the tribe binds the record's job and action to
   *  (`setatomic`, its base jobs' binding where the job has none): the ticks one play of the lists spans.
   *  Absent when the tribe binds no clip there. */
  readonly ticks?: number;
}

/**
 * Every `[gfxanimatomic]` program of one tribe, indexed by action then body bobseq name; first record
 * wins per `(action, seq)`. Filtering by `tribe` matters: the same body bobseq name recurs across the
 * human tribes with different frame lists, so the wrong tribe yields a plausible-but-wrong animation.
 * `tribe` is the `logictribe` (= `logicdefines.inc` `TRIBE_TYPE_*`; viking 1).
 */
export function gfxAtomicProgramsByAction(
  ir: ContentIr | null,
  tribe: number,
): Map<number, Map<string, GfxAtomicProgram>> {
  const byAction = new Map<number, Map<string, GfxAtomicProgram>>();
  const clipTicks = atomicClipTicks(ir, tribe);
  for (const row of ir?.gfxAtomics ?? []) {
    if (row.tribe !== tribe || row.bodySeq === undefined) continue;
    let bySeq = byAction.get(row.action);
    if (bySeq === undefined) {
      bySeq = new Map();
      byAction.set(row.action, bySeq);
    }
    if (!bySeq.has(row.bodySeq)) {
      const ticks = clipTicks(row.job, row.action);
      bySeq.set(row.bodySeq, {
        dirFrames: row.dirFrames,
        ...(row.mode !== undefined ? { mode: row.mode } : {}),
        ...(ticks !== undefined ? { ticks } : {}),
      });
    }
  }
  return byAction;
}

/**
 * `(job, action)` → the `length` of the clip `tribe` binds there, resolved as the simulation resolves a
 * settler's clip: the job's own `setatomic` binding, else its base jobs' (`inheritedAtomicBinding`).
 * Undefined for a job and action the tribe binds no clip to, or a bound clip the IR carries no length for,
 * which the simulation runs at its own default length.
 */
export function atomicClipTicks(ir: ContentIr | null, tribe: number): ClipTicks {
  return ir === null ? readClipTicks(ir, tribe) : heldOf(clipTicksByTribe, ir, tribe, readClipTicks);
}

/** The ticks of the clip a job plays an action over. */
type ClipTicks = (job: number, action: number) => number | undefined;

const clipTicksByTribe: ByIr<number, ClipTicks> = new WeakMap();

function readClipTicks(ir: ContentIr | null, tribe: number): ClipTicks {
  const lengthByName = new Map<string, number>();
  for (const clip of ir?.atomicAnimations ?? []) {
    if (!lengthByName.has(clip.name) && clip.length > 0) lengthByName.set(clip.name, clip.length);
  }
  const bindings = ir?.tribes?.find((row) => row.typeId === tribe)?.atomicBindings ?? [];
  const nameByBinding = new Map<string, string>();
  // Last record wins, the original's config-override reading of a repeated `setatomic`.
  for (const binding of bindings)
    nameByBinding.set(`${binding.jobType}/${binding.atomicId}`, binding.animation);
  const jobs = (ir?.jobs ?? []).flatMap(({ typeId, baseJob, allowedAtomics = [], forbiddenAtomics = [] }) =>
    typeId === undefined
      ? []
      : [{ typeId, baseJob, allowedAtomics: [...allowedAtomics], forbiddenAtomics: [...forbiddenAtomics] }],
  );
  return (job, action) => {
    const name = inheritedAtomicBinding(jobs, job, action, (bound) =>
      nameByBinding.get(`${bound}/${action}`),
    );
    return name === undefined ? undefined : lengthByName.get(name);
  };
}

/** The wait-atomic ladder (`jobtypes.ini` `allowatomic` 2..7) - the actions a standing body's authored
 *  wait programs sit on. */
const WAIT_ACTIONS = new Set([2, 3, 4, 5, 6, 7]);

/**
 * One tribe's standing-wait program per wait bobseq name. A body authors several wait programs, and the
 * `gfxanimmode 1` one wins because that is the one the original loops between fidgets. A body with no
 * mode-1 record keeps its first program, which a consumer loops as a named approximation.
 */
export function gfxWaitProgramsBySeq(ir: ContentIr | null, tribe: number): Map<string, GfxAtomicProgram> {
  const bySeq = new Map<string, GfxAtomicProgram>();
  const upgradesToBaseWait = (held: GfxAtomicProgram | undefined, mode: number | undefined): boolean =>
    held === undefined || (held.mode !== GFX_ANIM_MODE_LOOP && mode === GFX_ANIM_MODE_LOOP);
  for (const row of ir?.gfxAtomics ?? []) {
    if (row.tribe !== tribe || row.bodySeq === undefined || !WAIT_ACTIONS.has(row.action)) continue;
    if (row.dirFrames.every((list) => list.length === 0)) continue;
    if (!upgradesToBaseWait(bySeq.get(row.bodySeq), row.mode)) continue;
    bySeq.set(row.bodySeq, {
      dirFrames: row.dirFrames,
      ...(row.mode !== undefined ? { mode: row.mode } : {}),
    });
  }
  return bySeq;
}

/**
 * The indoor choreography as the scene asks for it: `(tribe, job, action)` → its `gfxanimmode 2`
 * program, first record winning. `tribe` is the `logictribe` the rows carry, which the sim's tribe
 * typeId matches for the viking (both 1). The job arrives in whichever space the running set uses and is
 * read back into the source's, the space the rows are keyed in. A job with no program of its own for the
 * action takes the civilian's: the well pump is authored for the civilian alone.
 *
 * A walk's `goodType` is rewritten from the source's id space into `goods`, the running content set's,
 * because that is the space the carry-gait table is keyed in. Joined by slug, the one id that survives
 * between them; a good the running set does not name draws no load at all.
 */
export function inHouseProgramLookup(ir: ContentIr | null, goods: readonly GoodRef[]): InHouseProgramLookup {
  const runningBySlug = new Map(goods.map((g) => [g.id, g.typeId]));
  const slugBySourceType = new Map((ir?.goods ?? []).map((g) => [g.typeId, g.id]));
  const runningGoodType = (sourceType: number): number => {
    const slug = slugBySourceType.get(sourceType);
    return (slug === undefined ? undefined : runningBySlug.get(slug)) ?? UNLOADED_GOOD_TYPE;
  };
  const byTribe = new Map<number, Map<string, GfxInHouseProgram>>();
  for (const row of ir?.gfxInHousePrograms ?? []) {
    let byJobAction = byTribe.get(row.tribe);
    if (byJobAction === undefined) {
      byJobAction = new Map();
      byTribe.set(row.tribe, byJobAction);
    }
    const key = `${row.job}/${row.action}`;
    if (byJobAction.has(key)) continue;
    byJobAction.set(key, {
      ...row,
      entries: row.entries.map((entry) =>
        entry.kind === 'walk' && entry.goodType !== UNLOADED_GOOD_TYPE
          ? { ...entry, goodType: runningGoodType(entry.goodType) }
          : entry,
      ),
    });
  }
  return (tribe, job, action) => {
    const byJobAction = byTribe.get(tribe);
    return (
      byJobAction?.get(`${canonicalJobType(job)}/${action}`) ?? byJobAction?.get(`${JOB_CIVILIST}/${action}`)
    );
  };
}

/** The original selects this one landscape loop for every tribe's holy-fire table entry. The house
 * records own only the repeated anchor points; the effect name is the original's shared one. */
export const HOLY_FIRE_EFFECT_NAME = 'fx fire incense';

/** One `[gfxanimatomic]` record as a clip candidate: the body bobseq it names and its own frame lists. */
export interface TribeClip {
  readonly seq: string;
  readonly program: GfxAtomicProgram;
}

/**
 * The clips one tribe's own records name for a job, each slot listing the candidates nearest job first:
 * which bobseq that civilization walks, waits and strikes with, and the records every other action
 * plays. The consumer takes the first its body draws.
 */
export interface TribeJobSeqs {
  readonly walk: readonly string[];
  /** Every unloaded gait the jobs' walk records name, the aggressive walks among them. */
  readonly gaits: readonly string[];
  readonly wait: readonly string[];
  readonly attack: readonly string[];
  /** Every attack record of the nearest job on the chain that authors one, in file order: the set the
   *  original rolls one swing from at each strike. */
  readonly attacks: readonly TribeClip[];
  /** Action → the remaining `[gfxanimatomic]` records (no wait, attack or indoor sub-clip). */
  readonly atomics: ReadonlyMap<number, readonly TribeClip[]>;
  /** Body bobseq → the `gfxbobseqhead` the first record naming it overlays, where that is another clip. */
  readonly heads: ReadonlyMap<string, string>;
}

const baseJobsByIr = new WeakMap<ContentIr, ReadonlyMap<number, number>>();

/** Each job's `jobtypes.ini` `baseJob`, where it has one. */
function baseJobs(ir: ContentIr): ReadonlyMap<number, number> {
  const kept = baseJobsByIr.get(ir);
  if (kept !== undefined) return kept;
  const baseOf = new Map<number, number>();
  for (const job of ir.jobs ?? []) {
    if (job.typeId !== undefined && job.baseJob !== undefined) baseOf.set(job.typeId, job.baseJob);
  }
  baseJobsByIr.set(ir, baseOf);
  return baseOf;
}

/** One tribe's own `[gfxwalkatomic]` and `[gfxanimatomic]` records of a job, in file order. */
interface JobRecords {
  readonly walks: NonNullable<ContentIr['gfxWalkAtomics']>[number][];
  readonly atomics: NonNullable<ContentIr['gfxAtomics']>[number][];
}

const recordsByJob: ByIr<number, ReadonlyMap<number, JobRecords>> = new WeakMap();

function readRecordsByJob(ir: ContentIr, tribe: number): ReadonlyMap<number, JobRecords> {
  const byJob = new Map<number, JobRecords>();
  const of = (job: number): JobRecords => {
    let records = byJob.get(job);
    if (records === undefined) {
      records = { walks: [], atomics: [] };
      byJob.set(job, records);
    }
    return records;
  };
  for (const row of ir.gfxWalkAtomics ?? []) if (row.tribe === tribe) of(row.job).walks.push(row);
  for (const row of ir.gfxAtomics ?? []) if (row.tribe === tribe) of(row.job).atomics.push(row);
  return byJob;
}

/**
 * The jobs a `(tribe, job)` clip lookup falls through, in order: each of `jobs`, then its `jobtypes.ini`
 * `baseJob` chain (hero → soldier class → unarmed soldier → civilian). That is the parent walk the
 * original takes when a job authors no record of its own. A repeated job stops the walk.
 */
export function clipLookupChain(ir: ContentIr | null, jobs: readonly number[]): number[] {
  const baseOf = ir === null ? new Map<number, number>() : baseJobs(ir);
  const chain: number[] = [];
  for (const start of jobs) {
    for (
      let job: number | undefined = start;
      job !== undefined && !chain.includes(job);
      job = baseOf.get(job)
    ) {
      chain.push(job);
    }
  }
  return chain;
}

/**
 * The clip names one tribe's own records give a job, from the records that civilization authors: the
 * unloaded `[gfxwalkatomic]` gait, the `[gfxanimatomic]` base wait (the `gfxanimmode 1` record where
 * there is one), the attack swing and the other actions' records. Every slot lists the answer of each job
 * on the lookup chain of `jobs` in turn, so a job that authors no record of its own inherits its base
 * job's, the way the original resolves a hero to its soldier class. The tribes disagree on which clip a
 * job plays - the egyptian unarmed soldier is authored on the spear clips, its longbowman on the
 * shortbow's - so a look that cannot draw the transcribed viking clip takes the answer its own tribe gives.
 *
 * Approximation: where a job authors several records for any other action, the original rolls among them
 * at each play; here they stay in file order and the consumer plays the first its body draws.
 */
export function tribeJobSeqs(ir: ContentIr | null, tribe: number, jobs: readonly number[]): TribeJobSeqs {
  const walk: string[] = [];
  const gaits: string[] = [];
  const wait: string[] = [];
  const attack: string[] = [];
  const attacks: TribeClip[] = [];
  const atomics = new Map<number, TribeClip[]>();
  const heads = new Map<string, string>();
  const clipTicks = atomicClipTicks(ir, tribe);
  const headNamed = new Set<string>();
  const push = (list: string[], seq: string): void => {
    if (!list.includes(seq)) list.push(seq);
  };
  const nameHead = (bodySeq: string, headSeq: string | undefined): void => {
    if (headNamed.has(bodySeq)) return;
    headNamed.add(bodySeq);
    if (headSeq !== undefined && headSeq !== bodySeq) heads.set(bodySeq, headSeq);
  };
  const records = ir === null ? undefined : heldOf(recordsByJob, ir, tribe, readRecordsByJob);
  for (const job of clipLookupChain(ir, jobs)) {
    const own = records?.get(job);
    let jobWalk: string | undefined;
    for (const row of own?.walks ?? []) {
      nameHead(row.bodySeq, row.headSeq);
      if (row.goodType !== UNLOADED_GOOD_TYPE) continue;
      jobWalk ??= row.bodySeq;
      push(gaits, row.bodySeq);
    }
    if (jobWalk !== undefined) push(walk, jobWalk);
    let jobWait: string | undefined;
    let waitIsBase = false;
    let jobAttack: string | undefined;
    const jobAttacks: TribeClip[] = [];
    for (const row of own?.atomics ?? []) {
      if (row.bodySeq === undefined) continue;
      nameHead(row.bodySeq, row.headSeq);
      if (row.subId !== undefined) continue;
      const program = { dirFrames: row.dirFrames, ...(row.mode !== undefined ? { mode: row.mode } : {}) };
      if (row.action === ATTACK_ATOMIC) {
        jobAttack ??= row.bodySeq;
        jobAttacks.push({ seq: row.bodySeq, program });
        continue;
      }
      // A wait-ladder record is the base wait candidate and, like any action, its own clip: the sim runs
      // the ladder's short slots as a stroke's rest, and the look draws that slot's fidget.
      if (WAIT_ACTIONS.has(row.action)) {
        if (jobWait === undefined || (!waitIsBase && row.mode === GFX_ANIM_MODE_LOOP)) {
          jobWait = row.bodySeq;
          waitIsBase = row.mode === GFX_ANIM_MODE_LOOP;
        }
      }
      let clips = atomics.get(row.action);
      if (clips === undefined) {
        clips = [];
        atomics.set(row.action, clips);
      }
      // The clip length of the look's own job, the one the simulation runs: an inherited record keeps its
      // lists but plays them over the clip the first job binds. Approximation for a look several jobs
      // share, which plays its first job's lengths.
      const ticks = clipTicks(jobs[0] ?? row.job, row.action);
      clips.push({ seq: row.bodySeq, program: ticks === undefined ? program : { ...program, ticks } });
    }
    if (jobWait !== undefined) push(wait, jobWait);
    if (jobAttack !== undefined) push(attack, jobAttack);
    if (attacks.length === 0) attacks.push(...jobAttacks);
  }
  return { walk, gaits, wait, attack, attacks, atomics, heads };
}

/** Every tribe's attack frame lists by body bobseq name, first record winning: the layout of a strip a
 *  tribe draws but binds no record for. */
export function attackProgramsBySeq(ir: ContentIr | null): Map<string, GfxAtomicProgram> {
  const bySeq = new Map<string, GfxAtomicProgram>();
  for (const row of ir?.gfxAtomics ?? []) {
    if (row.action !== ATTACK_ATOMIC || row.bodySeq === undefined || bySeq.has(row.bodySeq)) continue;
    bySeq.set(row.bodySeq, {
      dirFrames: row.dirFrames,
      ...(row.mode !== undefined ? { mode: row.mode } : {}),
    });
  }
  return bySeq;
}

/** One tribe's `gfxwalkframelist` per-`<dir>` lists, indexed by walk bobseq name (first record wins). */
export function gfxWalkFrameLists(
  ir: ContentIr | null,
  tribe: number,
): Map<string, readonly (readonly number[])[]> {
  const byName = new Map<string, readonly (readonly number[])[]>();
  for (const row of ir?.gfxWalkAtomics ?? []) {
    if (row.tribe !== tribe || row.dirFrames === undefined) continue;
    if (!byName.has(row.bodySeq)) byName.set(row.bodySeq, row.dirFrames);
  }
  return byName;
}

/**
 * The `[gfxwalkatomic]` loaded-gait table for one `(tribe, job)`, as good id-slug → body bobseq name (honey
 * → `human_man_generic_walk_potion`). Keyed by slug, not the source's `logicgoodtype`, because the running
 * content set's `typeId`s are content-relative while slugs are stable. A good with no record for this job
 * stays out of the map - the source's answer that the job shows no load for it.
 */
export function carryWalkSeqs(ir: ContentIr | null, tribe: number, job: number): Map<string, string> {
  const slugByType = new Map((ir?.goods ?? []).map((g) => [g.typeId, g.id]));
  const bySlug = new Map<string, string>();
  for (const row of ir?.gfxWalkAtomics ?? []) {
    if (row.tribe !== tribe || row.job !== job || row.goodType === UNLOADED_GOOD_TYPE) continue;
    const slug = slugByType.get(row.goodType);
    if (slug !== undefined && !bySlug.has(slug)) bySlug.set(slug, row.bodySeq);
  }
  return bySlug;
}
