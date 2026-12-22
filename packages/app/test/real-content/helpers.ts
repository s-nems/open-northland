import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { ANIMAL_BODY_IMAGELIB } from '@open-northland/content/catalog/animal-roster';
import type { WorldTribes } from '@open-northland/content/catalog/civilizations';
import { INDEXED_CHARACTER_PALETTE } from '@open-northland/content/catalog/roster';
import { TERRAIN_OPEN } from '@open-northland/content/catalog/terrain';
import {
  bodySequences,
  gfxAtomicProgramsByAction,
  humanSequences,
  playableSequences,
  sequencesFor,
} from '@open-northland/content/ir/joins';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { decodeTerrainDocument, lowerMapTerrain } from '@open-northland/content/map/ground';
import {
  loadRealContent,
  mergeRealContent,
  type RealContentMerge,
} from '@open-northland/content/real-content';
import { isAnimalBody } from '@open-northland/content/settler-gfx/index';
import { resolveAnimalJobLooks, resolveLooks } from '@open-northland/content/sprite-sheet/character-looks';
import { tribeCharacters } from '@open-northland/content/sprite-sheet/tribe-characters';
import {
  BOB_ATLASES_PATH,
  BobAtlasSet,
  bobAtlasManifest,
  type ContentSet,
  type SubMapId,
  type TerrainMapFile,
} from '@open-northland/data';
import type { TransitionRecord } from '@open-northland/editor/terrain';
import {
  type GroundView,
  groundView,
  MAP_DOCUMENT_SUFFIXES,
  type MapConversionView,
  mapConversionView,
  subMapStem,
} from '@open-northland/map-format';
import {
  type AtlasManifest,
  indexAtlasFrames,
  type SpriteLayer,
  type TextureSource,
} from '@open-northland/render';
import { halfCellMapFromCells } from '@open-northland/sim';
import { checkoutRoot } from '../support/checkout-root.js';

/**
 * Shared plumbing for the manual real-content suite (`npm run test:content` / `test:pipeline` -
 * docs/TEST-TOOLS.md "Real-content test modes"). The suite validates whatever content directory
 * `ON_CONTENT_DIR` points at (a fresh pipeline output under `test:pipeline`), defaulting to the
 * checkout's gitignored `content/`; every describe gates on {@link hasRealIr} so plain `npm test`
 * still skips cleanly on a bare checkout.
 */

/** The content directory under test: `ON_CONTENT_DIR` (absolute, or relative to the repo root) when set,
 *  else `content/`. Resolution rules mirror `scripts/test-modes/content.mjs` - keep them in step. */
export function contentDir(): string {
  const override = process.env.ON_CONTENT_DIR;
  if (override === undefined || override === '') return resolve(checkoutRoot(), 'content');
  return isAbsolute(override) ? override : resolve(checkoutRoot(), override);
}

const atlasSets = new Map<string, BobAtlasSet | null>();

/** The served `bobs/atlases.json` under test, read once per content directory; null when absent. */
function servedAtlasSet(): BobAtlasSet | null {
  const dir = contentDir();
  let set = atlasSets.get(dir);
  if (set === undefined) {
    const path = resolve(dir, BOB_ATLASES_PATH);
    set = existsSync(path) ? BobAtlasSet.parse(JSON.parse(readFileSync(path, 'utf8'))) : null;
    atlasSets.set(dir, set);
  }
  return set;
}

/** `stem`'s served manifest, decoded as the app reads it; undefined when the stem is not served. */
export function servedAtlasManifest(stem: string): AtlasManifest | undefined {
  const set = servedAtlasSet();
  return set === null ? undefined : bobAtlasManifest(set, stem);
}

/** Whether `stem`'s atlas manifest and the sheet it names are both served. */
export function servedAtlasExists(stem: string): boolean {
  const manifest = servedAtlasManifest(stem);
  return manifest !== undefined && existsSync(resolve(contentDir(), 'bobs', manifest.image));
}

export function irPath(): string {
  return resolve(contentDir(), 'ir.json');
}

/** `describe.runIf` gate: the whole suite skips on a checkout without generated content. */
export function hasRealIr(): boolean {
  return existsSync(irPath());
}

/** The served decoded maps under test, `<content>/maps/`. */
export function mapsDir(): string {
  return resolve(contentDir(), 'maps');
}

/** The content's served map file at `path`, `/maps/<file>`, as a page's fetch answers it: 404 for a
 *  file the content does not hold. */
export async function servedContentFile(path: string): Promise<Response> {
  const file = resolve(mapsDir(), path.replace(/^\/maps\//, ''));
  return existsSync(file) ? new Response(readFileSync(file)) : new Response(null, { status: 404 });
}

/** A served terrain document's stem: a map's id, a dotless slug, or a sub-map's `<id>.sub-<subMap>`;
 *  any other dotted stem is a sidecar (`.meta.json`, `.script.json`, ...), not terrain. */
const TERRAIN_STEM = /^[^.]+(\.sub-s\d+)?$/;
const TERRAIN_SUFFIX = MAP_DOCUMENT_SUFFIXES.terrain;

/** The stem the documents of map `mapId`, or of its sub-map `subMap`, are served under in `maps/`. */
export function servedStem(mapId: string, subMap: SubMapId | null = null): string {
  return subMap === null ? mapId : subMapStem(mapId, subMap);
}

/** The stems of the decoded map grids under test, sorted: every map's and every sub-map's. */
export function mapIds(): string[] {
  return readdirSync(mapsDir())
    .filter((file) => file.endsWith(TERRAIN_SUFFIX))
    .map((file) => file.slice(0, -TERRAIN_SUFFIX.length))
    .filter((stem) => TERRAIN_STEM.test(stem))
    .sort();
}

/** Map `mapId`'s served terrain as the game holds it once loaded over the IR under test. */
export function servedTerrain(mapId: string): TerrainMapFile {
  const document = JSON.parse(readFileSync(resolve(mapsDir(), `${mapId}${TERRAIN_SUFFIX}`), 'utf8'));
  return lowerMapTerrain(decodeTerrainDocument(document), rawIrUnderTest() as ContentIr);
}

/** The conversion view of the raw IR under test, the rows a converter lifts an original map with. */
export function conversionViewUnderTest(): MapConversionView {
  return mapConversionView(rawIrUnderTest() as Parameters<typeof mapConversionView>[0]);
}

/** The ground rows of the raw IR under test, which the editor's ground rules read. */
export function groundViewUnderTest(): GroundView {
  return groundView(rawIrUnderTest() as Parameters<typeof groundView>[0]);
}

/** The transition records of the raw IR under test, in content order. */
export function transitionRecordsUnderTest(): readonly TransitionRecord[] {
  return (rawIrUnderTest() as { readonly gfxPatternTransitions: readonly TransitionRecord[] })
    .gfxPatternTransitions;
}

/** The raw IR plus its sim-ready merge, loaded once per test run. */
export interface RealContentUnderTest {
  readonly real: ContentSet;
  readonly merge: RealContentMerge;
}

let rawIr: unknown;

/**
 * The raw parsed ir.json under test - for assertions over graphics lanes (`bobSequences`,
 * `buildingBobs`, `landscapeGfx`) that the sim's `ContentSet` does not carry. Callers gate on
 * {@link hasRealIr} and cast to a narrow local interface; a present-but-malformed IR throws loudly
 * (this suite never skips over broken content). Memoized like {@link loadContentUnderTest}.
 */
export function rawIrUnderTest(): unknown {
  rawIr ??= JSON.parse(readFileSync(irPath(), 'utf8'));
  return rawIr;
}

let underTest: Promise<RealContentUnderTest> | null = null;

/**
 * Parse the IR under test through the app's real boundary - `loadRealContent` (schema +
 * cross-reference validation) then `mergeRealContent` (clean-room balance overlays) - exactly the
 * path the browser entries run, so a break here is a break the game would hit. Memoized: the
 * multi-MB IR parses once for the whole suite.
 */
/** A `fetch` that serves the IR under test off disk for the one URL the loader requests. */
export const serveIrFetch: typeof fetch = (input) =>
  Promise.resolve(
    String(input) === '/ir.json'
      ? new Response(readFileSync(irPath(), 'utf8'))
      : new Response(null, { status: 404 }),
  );

export function loadContentUnderTest(): Promise<RealContentUnderTest> {
  underTest ??= (async () => {
    const real = await loadRealContent(serveIrFetch);
    if (real === null) throw new Error(`no ir.json at ${irPath()} - run via npm run test:content`);
    return { real, merge: mergeRealContent(real) };
  })();
  return underTest;
}

/** A tribe's character table as {@link characterTablesUnderTest} resolves it. */
export type CharacterTableUnderTest = ReturnType<typeof tribeCharacters>;

/**
 * The character tables of `civilizations` resolved over the generated body and head atlases, the way the sprite
 * sheet builds them, so a test can read what clip a look binds to an action. Null on a checkout whose
 * content has no rendered bobs.
 */
export function characterTablesUnderTest(
  civilizations: WorldTribes,
): Map<number, CharacterTableUnderTest> | null {
  if (!existsSync(resolve(contentDir(), 'bobs'))) return null;
  const ir = rawIrUnderTest() as ContentIr;
  const source = {} as TextureSource;
  const layerFor = (stem: string): SpriteLayer | undefined => {
    const manifest = servedAtlasManifest(stem);
    return manifest === undefined
      ? undefined
      : { source, atlas: indexAtlasFrames(manifest.width, manifest.height, manifest.frames) };
  };
  const looksByTribe = resolveLooks(ir, civilizations, INDEXED_CHARACTER_PALETTE);
  const animalJobsByTribe = resolveAnimalJobLooks(ir, civilizations);
  const layersByBody = new Map<string, { body: SpriteLayer; headsByStem: Map<string, SpriteLayer> }>();
  const bmdByStem = new Map<string, string>();
  for (const bySpec of looksByTribe.values()) {
    for (const look of [...bySpec.values()].flat()) {
      bmdByStem.set(look.bodyStem, look.bodyBmd);
      let loaded = layersByBody.get(look.bodyStem);
      if (loaded === undefined) {
        const body = layerFor(look.bodyStem);
        if (body === undefined) continue;
        loaded = { body, headsByStem: new Map() };
        layersByBody.set(look.bodyStem, loaded);
      }
      for (const stem of look.headStems) {
        const head = loaded.headsByStem.get(stem) ?? layerFor(stem);
        if (head !== undefined) loaded.headsByStem.set(stem, head);
      }
    }
  }
  for (const byJob of animalJobsByTribe.values()) {
    for (const look of [...byJob.values()].flat()) {
      const body = layerFor(look.bodyStem);
      if (body !== undefined) layersByBody.set(look.bodyStem, { body, headsByStem: new Map() });
    }
  }
  const allSequences = humanSequences(ir);
  const animalSequences = sequencesFor(ir, ANIMAL_BODY_IMAGELIB);
  // The IR's own goods stand in for the running set's, so the per-good carry gaits bind as they would.
  const goods = (ir.goods ?? []).map(({ typeId, id }) => ({ typeId, id }));
  const sequencesByBody = new Map(
    [...layersByBody].map(([stem, layers]) => [
      stem,
      isAnimalBody(stem)
        ? playableSequences(animalSequences, layers.body.atlas)
        : bodySequences(ir, bmdByStem.get(stem) ?? stem, layers.body.atlas),
    ]),
  );
  // As the sheet does, the first civilization is the base every other one fills its missing looks from.
  const tables = new Map<number, CharacterTableUnderTest>();
  const basePrograms = gfxAtomicProgramsByAction(ir, civilizations[0]);
  let base: CharacterTableUnderTest;
  for (const tribe of civilizations) {
    const inputs = {
      looks: looksByTribe.get(tribe) ?? new Map(),
      animalJobs: animalJobsByTribe.get(tribe) ?? new Map(),
      layersByBody,
      sequencesByBody,
      sequences: allSequences,
      basePrograms,
      baseTribe: civilizations[0],
    };
    const table = tribeCharacters(ir, goods, tribe, inputs, base);
    base ??= table;
    tables.set(tribe, table);
  }
  return tables;
}

/** A square CELL map of one terrain class, open ground by default; the merge injects the sim nav
 *  classes, so the sandbox terrain ids resolve on real content. */
export function uniformMap(cells: number, terrain: number = TERRAIN_OPEN) {
  return halfCellMapFromCells({
    width: cells,
    height: cells,
    typeIds: new Array(cells * cells).fill(terrain),
  });
}
