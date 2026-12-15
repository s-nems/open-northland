import type {
  AtlasFrame,
  ByJobTable,
  FrameListAnim,
  SettlerCharacter,
  SettlerStateBinding,
  SpriteAtlas,
  SpriteFrameRef,
  SpriteLayer,
} from '@open-northland/render';
import { isFrankishHeroineSlot } from '../../catalog/jobs.js';
import {
  attackProgramsBySeq,
  carryWalkSeqs,
  clipLookupChain,
  type GfxAtomicProgram,
  gfxAtomicProgramsByAction,
  gfxWaitProgramsBySeq,
  gfxWalkFrameLists,
  tribeJobSeqs,
} from '../ir/joins.js';
import type { BobSeqRow, ContentIr } from '../ir/rows.js';
import {
  ADULT_CHARACTER_BY_JOB,
  borrowedGaitHeadAtlas,
  borrowedHeadAtlas,
  CHARACTER_SPEC_ENTRIES,
  type CharacterSpec,
  type CharacterSpecId,
  carryHeadFallback,
  characterBinding,
  frameListsByFacing,
  type GoodRef,
  HERO_LOOK_JOBS,
  type HeadClip,
  headBinding,
  headClips,
  IDLE_ACTIONS,
  isAnimalBody,
  UNARMED_WARRIOR_SPEC,
  WARRIOR_JOBS,
  WARRIOR_SPEC_BY_WEAPON_GOOD_SLUG,
  YOUNG_CHARACTER_BY_JOB,
} from '../settler-gfx/index.js';
import type { LoadedLook, ResolvedLook } from './character-looks.js';

/**
 * A body layer with every frame's draw offset dropped by `shift` px (no shift → the layer verbatim) - the
 * anchor calibration a `CharacterSpec.feetShiftY` declares. The cast-shadow twin moves with it: body and
 * silhouette print from one anchor, so a correction to that anchor applies to both.
 */
function feetShiftedLayer(layer: SpriteLayer, shift: number | undefined): SpriteLayer {
  if (shift === undefined || shift === 0) return layer;
  return {
    ...layer,
    atlas: feetShiftedAtlas(layer.atlas, shift),
    ...(layer.shadow !== undefined
      ? { shadow: { ...layer.shadow, atlas: feetShiftedAtlas(layer.shadow.atlas, shift) } }
      : {}),
  };
}

/** Each atlas shifted once per shift: the looks of a body share one copy of its frames. */
const shiftedAtlases = new WeakMap<SpriteAtlas, Map<number, SpriteAtlas>>();

function feetShiftedAtlas(atlas: SpriteAtlas, shift: number): SpriteAtlas {
  let byShift = shiftedAtlases.get(atlas);
  if (byShift === undefined) {
    byShift = new Map();
    shiftedAtlases.set(atlas, byShift);
  }
  const kept = byShift.get(shift);
  if (kept !== undefined) return kept;
  const frames = new Map<number, AtlasFrame>();
  for (const [id, frame] of atlas.frames) frames.set(id, { ...frame, offsetY: frame.offsetY + shift });
  const shifted = { ...atlas, frames };
  byShift.set(shift, shifted);
  return shifted;
}

/** The head overlay's binding when it differs from the body's: the source's head clips, then the walk's
 *  head for a carry gait whose head clip is blank. */
function headBindingFor(
  binding: SettlerStateBinding,
  heads: readonly SpriteLayer[],
  clips: ReadonlyMap<number, HeadClip>,
): SettlerStateBinding | undefined {
  // All of a body's heads share one bob layout, so the first head atlas stands for the set.
  const headAtlas = heads[0]?.atlas;
  if (headAtlas === undefined) return undefined;
  const head = carryHeadFallback(headBinding(binding, clips) ?? binding, headAtlas);
  return head === binding ? undefined : head;
}

/** Head layer → walk clip start → the layer with its blank clips borrowed; several looks and tribes share
 *  one head set, so each is copied once. */
const borrowedHeadLayers = new WeakMap<SpriteLayer, Map<number, SpriteLayer>>();

/** `heads`, each with the body clips its set leaves blank borrowed from the other heads on the body,
 *  standing in the walk's head. */
function withBorrowedHeadClips(
  heads: readonly SpriteLayer[],
  headsByStem: ReadonlyMap<string, SpriteLayer>,
  seqByName: ReadonlyMap<string, BobSeqRow>,
  walk: SettlerStateBinding['moving'],
): SpriteLayer[] {
  const walkStart = typeof walk === 'object' ? walk.start : walk;
  const stand = [...seqByName.values()].find((row) => row.start === walkStart);
  if (stand === undefined) return [...heads];
  return heads.map((layer) => {
    const byStand = borrowedHeadLayers.get(layer) ?? new Map<number, SpriteLayer>();
    borrowedHeadLayers.set(layer, byStand);
    const cached = byStand.get(stand.start);
    if (cached !== undefined) return cached;
    const donors = [...headsByStem.values()].filter((other) => other !== layer).map((other) => other.atlas);
    const atlas = borrowedHeadAtlas(layer.atlas, donors, seqByName.values(), stand);
    const borrowed = atlas === layer.atlas ? layer : { ...layer, atlas };
    byStand.set(stand.start, borrowed);
    return borrowed;
  });
}

/** The block start and stride of a ×8 strip anim, or undefined for any other frame ref. */
function strip(
  ref: SpriteFrameRef | undefined,
): { readonly start: number; readonly stride: number } | undefined {
  return typeof ref === 'object' && 'stride' in ref ? { start: ref.start, stride: ref.stride } : undefined;
}

/**
 * The cart figure of a look whose body draws no driving gait of its own: `base`'s driving body under the
 * look's palettes and heads, each head in its own walk pose on the driver's neck. Original data: only the
 * viking body and head sets draw the trader with his cart; the other civilizations' sets end before those
 * frames. Approximation: the figure keeps the base tribe's body.
 */
function cartDriverFor(
  own: SettlerCharacter,
  base: SettlerCharacter | undefined,
  spec: CharacterSpec,
): SettlerCharacter | undefined {
  const baseDrives = base?.binding.cartDrive;
  const walk = strip(own.binding.moving);
  if (spec.cartDrive === undefined || own.binding.cartDrive !== undefined) return undefined;
  if (base === undefined || baseDrives === undefined || own.heads === undefined || walk === undefined)
    return undefined;
  const donors = (base.heads ?? []).map((head) => head.atlas);
  const gaits = Object.entries(spec.cartDrive).flatMap(([vehicleType, { headShifts }]) => {
    const gait = strip(baseDrives[Number(vehicleType)]?.moving);
    return gait === undefined ? [] : [{ ...gait, headShifts }];
  });
  return {
    body: base.body,
    ...(own.indexed === false ? { indexed: false } : {}),
    ...(own.palette !== undefined ? { palette: own.palette } : {}),
    heads: own.heads.map((layer) => {
      const atlas = borrowedGaitHeadAtlas(layer.atlas, donors, gaits, walk);
      return atlas === layer.atlas ? layer : { ...layer, atlas };
    }),
    binding: base.binding,
  };
}

/** The idle-action clips this body's bob pool draws, other than its base wait: a human body's `wait`
 *  sequences, an animal body's every idle clip. Render schedules them; the rows only define the clips.
 *  They come from the first job in `jobs` naming any, so an armed soldier never fidgets in the unarmed
 *  soldier's empty-handed wait its class degrades through. */
function characterIdleFidgets(
  ir: ContentIr | null,
  tribe: number,
  jobs: readonly number[],
  look: ResolvedLook,
  seqByName: ReadonlyMap<string, BobSeqRow>,
  atlas: SpriteAtlas,
  idle: SettlerStateBinding['idle'],
): readonly FrameListAnim[] {
  const out: FrameListAnim[] = [];
  const seen = new Set<string>();
  const base =
    typeof idle === 'object' && 'frameLists' in idle
      ? `${idle.start}/${JSON.stringify(idle.frameLists)}`
      : '';
  const idleRows = (ir?.gfxAtomics ?? []).filter(
    (row) =>
      row.tribe === tribe &&
      IDLE_ACTIONS.includes(row.action) &&
      row.bodySeq !== undefined &&
      (isAnimalBody(look.bodyBmd) || /wait/i.test(row.bodySeq)),
  );
  const ownJob = jobs.find((job) => idleRows.some((row) => row.job === job));
  for (const row of idleRows) {
    if (row.job !== ownJob || row.bodySeq === undefined) continue;
    const seq = seqByName.get(row.bodySeq);
    if (seq === undefined || row.dirFrames.every((list) => list.length === 0)) continue;
    if (
      row.dirFrames.some((list) =>
        list.some((offset) => {
          const frame = atlas.frames.get(seq.start + offset);
          return frame === undefined || frame.width === 0 || frame.height === 0;
        }),
      )
    )
      continue;
    const frameLists = frameListsByFacing(row.dirFrames);
    const key = `${seq.start}/${JSON.stringify(frameLists)}`;
    if (key === base || seen.has(key)) continue;
    seen.add(key);
    out.push({ start: seq.start, frameLists });
  }
  return out;
}

/**
 * `bound` with its idle gestures. Approximation: a look whose base wait is one held frame, as the monster
 * tribes author it, plays its gestures back to back the way an animal plays its waits, since standing on
 * that frame between gestures reads as a frozen body. The source gives no cadence for either schedule.
 */
function withIdleGestures(
  bound: SettlerStateBinding,
  gestures: readonly FrameListAnim[],
): SettlerStateBinding {
  if (gestures.length === 0) return bound;
  // Keep ordinary waits in a continuous schedule when a separate rare gesture (a bowman's wave)
  // owns the fidget interval. Otherwise every wait would delay the wave by another full interval.
  if (bound.idleFidgets !== undefined && bound.idleFidgets.length > 0) {
    const baseWait = typeof bound.idle === 'object' && 'frameLists' in bound.idle ? [bound.idle] : [];
    return { ...bound, idleChoices: [...baseWait, ...gestures] };
  }
  return isHeldFrame(bound.idle) ? { ...bound, idleChoices: gestures } : { ...bound, idleFidgets: gestures };
}

function isHeldFrame(ref: SettlerStateBinding['idle']): boolean {
  return typeof ref === 'object' && 'frameLists' in ref && ref.frameLists.every((list) => list.length <= 1);
}

/** Original behavior: every hero job glows in its owner's colour, and the Frankish heroine slot never
 *  does, whatever its mission behaviour asks. */
function heroGlow(tribe: number, job: number): NonNullable<SettlerCharacter['glow']> {
  return isFrankishHeroineSlot(tribe, job) ? 'never' : 'always';
}

/** `char` and each appearance variant it picks from, all set to `glow`. */
function withGlow(char: SettlerCharacter, glow: NonNullable<SettlerCharacter['glow']>): SettlerCharacter {
  const variants = char.variants?.map((variant) => ({ ...variant, glow }));
  return { ...char, glow, ...(variants !== undefined ? { variants } : {}) };
}

/** What one tribe's table is composed from: its looks, the loaded bob sets, each body's playable
 *  `[bobseq]` rows, and every human row, where a head clip is looked up whether or not the body draws it. */
export interface TribeCharacterInputs {
  readonly looks: ReadonlyMap<CharacterSpecId, readonly ResolvedLook[]>;
  readonly animalJobs?: ReadonlyMap<number, readonly ResolvedLook[]>;
  readonly layersByBody: ReadonlyMap<string, LoadedLook>;
  readonly sequencesByBody: ReadonlyMap<string, ReadonlyMap<string, BobSeqRow>>;
  readonly sequences: ReadonlyMap<string, BobSeqRow>;
  /** The base tribe's `[gfxanimatomic]` programs, for the clips this tribe authors none for. */
  readonly basePrograms?: ReadonlyMap<number, ReadonlyMap<string, GfxAtomicProgram>>;
  /** The base tribe, whose attack records for a job also roll where they name this tribe's bound swing. */
  readonly baseTribe?: number;
}

/**
 * One civilization's per-job character table, or `undefined` when neither it nor `base` yields a default
 * look. The same character specs compose from this tribe's own `[jobbasegraphics]` bobs and its own
 * animation programs: the same body bobseq name recurs across the tribes with different per-direction
 * frame lists, so a soldier drawing another tribe's programs would swing the wrong motion.
 *
 * A tribe authors only part of the roster - the werewolf authors a soldier and nothing else, the
 * weresnake a soldier and its animal forms - so every slot it leaves empty is filled from `base`, and
 * `unseenJobs` names the adult jobs whose `baseJob` chain reaches none of its records, which draw nothing.
 * Approximation: a job whose chain does reach a record but whose own spec the tribe lacks wears the
 * base tribe's look for that job, where the original would draw the record's body.
 */
export function tribeCharacters(
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  tribe: number,
  inputs: TribeCharacterInputs,
  base?: ByJobTable<SettlerCharacter>,
): ByJobTable<SettlerCharacter> | undefined {
  const programsByAction = gfxAtomicProgramsByAction(ir, tribe);
  const attackPrograms = attackProgramsBySeq(ir);
  const waitBySeq = gfxWaitProgramsBySeq(ir, tribe);
  const walkLists = gfxWalkFrameLists(ir, tribe);
  // This civilization's indoor craft clips; each body keeps the ones its own atlas holds sequences for.
  const subClips = (ir?.gfxAtomics ?? []).filter((row) => row.tribe === tribe && row.subId !== undefined);

  const resolveCharacter = (
    spec: CharacterSpec,
    looks: readonly ResolvedLook[],
  ): SettlerCharacter | undefined => {
    // The first look in the spec's chain that both decoded and binds: a record can name a body the
    // pipeline emits no atlas for, or one whose clips this tribe's programs do not drive, and that class
    // must degrade to the tribe's plain soldier rather than to its civilian.
    for (const look of looks) {
      const layers = inputs.layersByBody.get(look.bodyStem);
      const seqByName = inputs.sequencesByBody.get(look.bodyStem);
      if (layers === undefined || seqByName === undefined) continue;
      const authoredHeads = look.headStems
        .map((stem) => layers.headsByStem.get(stem))
        .filter((l): l is SpriteLayer => l !== undefined);
      const tribeSeqs = tribeJobSeqs(ir, tribe, spec.gfxJobs);
      const bound = characterBinding(spec, seqByName, goods, {
        ...(spec.logicJob !== undefined ? { carrySeqBySlug: carryWalkSeqs(ir, tribe, spec.logicJob) } : {}),
        // Own-clip names keyed by the settler's job, as the original looks them up, never by the record
        // that drew the body: the spec's own job first, so a class whose body the tribe does not author
        // still gets the motion it authors for that class (the egyptian longbowman's shortbow swing on the
        // saracen soldier body), then the classes it degrades through.
        tribeSeqs,
        programsByAction,
        ...(inputs.basePrograms !== undefined ? { basePrograms: inputs.basePrograms } : {}),
        attackPrograms,
        ...(inputs.baseTribe !== undefined
          ? { baseAttacks: tribeJobSeqs(ir, inputs.baseTribe, spec.gfxJobs).attacks }
          : {}),
        waitBySeq,
        walkLists,
        subClips,
        bodyAtlas: layers.body.atlas,
        headAtlases: withBorrowedHeadClips(
          authoredHeads,
          layers.headsByStem,
          seqByName,
          seqByName.get(spec.walkSeq ?? '')?.start,
        ).map((head) => head.atlas),
      });
      if (bound === null) continue;
      const idleFidgets = characterIdleFidgets(
        ir,
        tribe,
        spec.gfxJobs,
        look,
        seqByName,
        layers.body.atlas,
        bound.idle,
      );
      const binding = withIdleGestures(bound, idleFidgets);
      // The carry fallback reads the authored frames, so a carry gait keeps the walk's animated head.
      const head = headBindingFor(
        binding,
        authoredHeads,
        headClips(seqByName, tribeSeqs.heads, inputs.sequences),
      );
      const heads = withBorrowedHeadClips(authoredHeads, layers.headsByStem, seqByName, binding.moving);
      const character: SettlerCharacter = {
        body: feetShiftedLayer(layers.body, spec.feetShiftY),
        ...(look.indexed ? { palette: look.palette } : { indexed: false }),
        ...(heads.length > 0 ? { heads } : {}),
        binding,
        ...(head !== undefined ? { headBinding: head } : {}),
      };
      const baseLook = spec.gfxJobs[0] === undefined ? undefined : base?.byJob?.[spec.gfxJobs[0]];
      const cartDriver = cartDriverFor(character, baseLook, spec);
      return cartDriver !== undefined ? { ...character, cartDriver } : character;
    }
    return undefined;
  };
  const bySpec = new Map<CharacterSpecId, SettlerCharacter>();
  for (const [specId, spec] of CHARACTER_SPEC_ENTRIES) {
    const character = resolveCharacter(spec, inputs.looks.get(specId) ?? []);
    if (character !== undefined) bySpec.set(specId, character);
  }

  const fallback = bySpec.get('civilian') ?? base?.default;
  if (fallback === undefined) return undefined;
  const byJob: Record<number, SettlerCharacter> = { ...base?.byJob };
  for (const [job, specId] of Object.entries(ADULT_CHARACTER_BY_JOB)) {
    const char = bySpec.get(specId);
    if (char !== undefined) byJob[Number(job)] = char;
  }
  const animalBodyJobs: number[] = [];
  for (const [job, looks] of inputs.animalJobs ?? []) {
    const char = resolveCharacter({ gfxJobs: [job] }, looks);
    if (char !== undefined) {
      byJob[job] = char;
      animalBodyJobs.push(job);
    }
  }
  const youngByJob: Record<number, SettlerCharacter> = { ...base?.youngByJob };
  for (const [job, specId] of Object.entries(YOUNG_CHARACTER_BY_JOB)) {
    const char = bySpec.get(specId);
    if (char !== undefined) youngByJob[Number(job)] = char;
  }
  const fixedByJob: Record<number, SettlerCharacter> = { ...base?.fixedByJob };
  for (const job of HERO_LOOK_JOBS) {
    const char = byJob[job];
    if (char !== undefined) fixedByJob[job] = withGlow(char, heroGlow(tribe, job));
  }
  // These mission jobs name their whole animal body by job. A worn weapon may drive combat, but it
  // must not replace the wolf/lion/bear body with the weapon class's generic warrior look.
  for (const job of animalBodyJobs) {
    const char = byJob[job];
    if (char !== undefined) fixedByJob[job] = char;
  }
  // The equipped-weapon look table, joined slug → the running content's good typeId, so the key matches
  // whatever `Equipment.weapon.goodType` the sim actually stamps.
  const byWeaponGood: Record<number, SettlerCharacter> = { ...base?.byWeaponGood };
  for (const good of goods) {
    const specId = WARRIOR_SPEC_BY_WEAPON_GOOD_SLUG[good.id];
    if (specId === undefined) continue;
    const char = bySpec.get(specId);
    if (char !== undefined) byWeaponGood[good.typeId] = char;
  }
  // The disarmed look, keyed by the re-armable jobs only.
  const unarmedByJob: Record<number, SettlerCharacter> = { ...base?.unarmedByJob };
  const bareWarrior = bySpec.get(UNARMED_WARRIOR_SPEC);
  if (bareWarrior !== undefined) for (const job of WARRIOR_JOBS) unarmedByJob[job] = bareWarrior;
  const unseenJobs = unrecordedJobs(ir, tribe);
  return {
    byJob,
    youngByJob,
    fixedByJob,
    byWeaponGood,
    unarmedByJob,
    ...(unseenJobs.size > 0 ? { unseenJobs } : {}),
    default: fallback,
  };
}

/**
 * The adult jobs `tribe` authors no `[jobbasegraphics]` record for anywhere on their `baseJob` chain.
 * Original behavior: such a job draws the file's first record, the viking baby, whose few frames its
 * clips point past, so the human stands invisible (the werewolf scouts a map author keeps out of sight
 * on purpose). A tribe that authors no record at all is synthetic content and keeps the base looks.
 */
function unrecordedJobs(ir: ContentIr | null, tribe: number): ReadonlySet<number> {
  const recorded = new Set<number>();
  for (const row of ir?.jobGraphics ?? []) if (row.tribe === tribe) recorded.add(row.job);
  const unseen = new Set<number>();
  if (recorded.size === 0) return unseen;
  for (const job of ir?.jobs ?? []) {
    const id = job.typeId;
    if (id === undefined || YOUNG_CHARACTER_BY_JOB[id] !== undefined) continue;
    if (!clipLookupChain(ir, [id]).some((link) => recorded.has(link))) unseen.add(id);
  }
  return unseen;
}
