import { NO_PEOPLE_TRIBE } from '@open-northland/data';
import type { ByJobTable, SettlerCharacter, SettlerCharacterSet } from '@open-northland/render';
import { ANIMAL_BODY_IMAGELIB } from '../catalog/animal-roster.js';
import type { WorldTribes } from '../catalog/civilizations.js';
import {
  bodySequences,
  gfxAtomicProgramsByAction,
  humanSequences,
  playableSequences,
  sequencesFor,
} from '../ir/joins.js';
import type { ContentIr } from '../ir/rows.js';
import { type GoodRef, isAnimalBody } from '../settler-gfx/index.js';
import {
  type LoadedLook,
  loadLookLayers,
  type ResolvedLook,
  resolveAnimalJobLooks,
  resolveLooks,
} from './character-looks.js';
import { type TribeCharacterInputs, tribeCharacters } from './tribe-characters.js';

/** A map's hidden man belongs to no people and has no look. */
const NO_PEOPLE: ReadonlySet<number> = new Set([NO_PEOPLE_TRIBE]);

/** The characters of a sheet, and the way to add a civilization's to them while the sheet draws. */
export interface GrowingCharacters {
  readonly set: SettlerCharacterSet;
  /** Load `tribe`'s looks into {@link set}, composed over the base table as the first ones were; resolves
   *  with whether the set took any it lacked. */
  grow(tribe: number): Promise<boolean>;
}

/**
 * Load the per-job {@link SettlerCharacterSet} for every civilization in `tribes`, the first of which is
 * the base. Each composes the same character specs from its own `[jobbasegraphics]` bobs and its own
 * animation programs, and fills what it does not author from the base table. A head that 404s is skipped
 * and a body that 404s or does not bind advances the look's chain. Returns `undefined`, degrading the
 * sheet to the single-body settler path, when the IR carries no sequences or the base tribe cannot be
 * built.
 */
export async function loadCharacters(
  ir: ContentIr | null,
  goods: readonly GoodRef[],
  /** The skin every bob set loads in, or `undefined` to keep each record's own authored one. */
  palette: string | undefined,
  tribes: WorldTribes,
): Promise<GrowingCharacters | undefined> {
  if (ir?.bobSequences === undefined || ir.bobSequences.length === 0) return undefined;

  const sequences = humanSequences(ir);
  // An animal body plays the animal bob set's own table.
  const animalSequences = sequencesFor(ir, ANIMAL_BODY_IMAGELIB);
  const layersByBody = new Map<string, LoadedLook>();
  const sequencesByBody = new Map<string, ReturnType<typeof bodySequences>>();
  /** Each body's load in flight, which a load of the same body waits for before it asks again. */
  const bodyLoads = new Map<string, Promise<void>>();
  /** Load body `stem` with every head `looks` name on it, and its sequences, unless it holds them already.
   *  A table composed before keeps the layers it was composed from. */
  const loadBody = (stem: string, looks: readonly ResolvedLook[]): Promise<void> => {
    // A load that failed told its own caller; the next one asks again.
    const before = (bodyLoads.get(stem) ?? Promise.resolve()).catch(() => undefined);
    const load = before.then(async () => {
      const held = layersByBody.get(stem);
      const lacks =
        held === undefined ||
        looks.some((look) => look.headStems.some((head) => !held.headsByStem.has(head)));
      if (!lacks) return;
      const layers = (await loadLookLayers(looks)).get(stem);
      // A body that 404s stays unloaded, so its looks fall back.
      if (layers === undefined) return;
      layersByBody.set(stem, layers);
      sequencesByBody.set(
        stem,
        isAnimalBody(stem)
          ? playableSequences(animalSequences, layers.body.atlas)
          : bodySequences(ir, looks[0]?.bodyBmd ?? stem, layers.body.atlas),
      );
    });
    bodyLoads.set(stem, load);
    return load;
  };
  const loadBodies = async (looks: readonly ResolvedLook[]): Promise<void> => {
    const byBody = new Map<string, ResolvedLook[]>();
    for (const look of looks) byBody.set(look.bodyStem, [...(byBody.get(look.bodyStem) ?? []), look]);
    await Promise.all([...byBody].map(([stem, of]) => loadBody(stem, of)));
  };
  const looksOf = (of: readonly number[]) => {
    const looksByTribe = resolveLooks(ir, of, palette);
    const animalJobsByTribe = resolveAnimalJobLooks(ir, of);
    const looks = [
      ...[...looksByTribe.values()].flatMap((bySpec) => [...bySpec.values()].flat()),
      ...[...animalJobsByTribe.values()].flatMap((byJob) => [...byJob.values()].flat()),
    ];
    return { looksByTribe, animalJobsByTribe, looks };
  };
  const first = looksOf(tribes);
  await loadBodies(first.looks);

  const basePrograms = gfxAtomicProgramsByAction(ir, tribes[0]);
  const inputsFor = (read: ReturnType<typeof looksOf>, tribe: number): TribeCharacterInputs => ({
    looks: read.looksByTribe.get(tribe) ?? new Map(),
    animalJobs: read.animalJobsByTribe.get(tribe) ?? new Map(),
    layersByBody,
    sequencesByBody,
    sequences,
    basePrograms,
    baseTribe: tribes[0],
  });
  const baseTable = tribeCharacters(ir, goods, tribes[0], inputsFor(first, tribes[0]));
  if (baseTable === undefined) return undefined;
  const byTribe: Record<number, ByJobTable<SettlerCharacter>> = { [tribes[0]]: baseTable };
  for (const tribe of tribes.slice(1)) {
    const table = tribeCharacters(ir, goods, tribe, inputsFor(first, tribe), baseTable);
    if (table !== undefined) byTribe[tribe] = table;
  }
  return {
    set: { ...(byTribe[tribes[0]] ?? baseTable), byTribe, unseenTribes: NO_PEOPLE },
    async grow(tribe) {
      if (byTribe[tribe] !== undefined) return false;
      const read = looksOf([tribe]);
      await loadBodies(read.looks);
      const table = tribeCharacters(ir, goods, tribe, inputsFor(read, tribe), baseTable);
      if (table === undefined) return false;
      byTribe[tribe] = table;
      return true;
    },
  };
}
