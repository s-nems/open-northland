/**
 * Builds the local test map "Sakurawiese" with the custom people "Sakuravolk". The map replaces
 * every settler-art slot (body and heads of every job) and every building body with the synthetic
 * graphics of `generate.ts`, so the people has its own men, women, children, soldiers, heroes,
 * names, emblem and houses. The map is written to `content/maps` and listed in
 * `content/maps-index.json` so the dev server shows it without a restart.
 *
 * Run from the repository root: `npx tsx test-graphics/generate.ts && npx tsx test-graphics/create-map.ts`
 */
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildableBuildingTypes, resolveCustomPeoples } from '@open-northland/content/custom-peoples/compile';
import { buildingGraphicSource, settlerArtSlots } from '@open-northland/content/custom-peoples/sources';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import {
  type CustomBuildingLook,
  type CustomGraphic,
  type CustomGraphicPalette,
  type CustomPeople,
  type CustomPeopleArtistSlot,
  customBuildingSetId,
  MapsIndex,
  type MapsIndexEntry,
  parseGeneratedContentSet,
} from '@open-northland/data';
import { writeEditorDocument } from '@open-northland/editor/model';
import { blankMap, groundRules } from '@open-northland/editor/terrain';
import {
  assetIdOf,
  BriefingDocument,
  encodeTerrain,
  groundView,
  loweringRowsOf,
  type MapAssetFile,
  type MapFiles,
  MetaDocument,
  mapRulesFingerprint,
  ScriptDocument,
  TerrainDocument,
  TextsDocument,
  validateMap,
  writeMapDocument,
} from '@open-northland/map-format';
import { ownMapsIndexRow } from '@open-northland/map-import/index-entry';
import { mapZip } from '@open-northland/map-import/map-zip';

const MAP_ID = '2f6d5c1a-9b3e-4c7d-8a1b-6e4f2d9c7a30';
const MAP_TITLE = {
  ger: 'Sakurawiese (Testkarte)',
  eng: 'Sakura Meadow (test map)',
} as const;
const MAP_DESCRIPTION = {
  ger: 'Testkarte für das eigene Volk Sakuravolk: eigene Bewohner, Frauen, Kinder, Soldaten, Helden und Gebäude aus importierten Grafiken.',
  eng: 'Test map for the custom people Sakuravolk: its own settlers, women, children, soldiers, heroes and buildings from imported graphics.',
} as const;
const LANGUAGE = 'ger' as const;
const RELEASED = '0.9.0';
const MADE_AT = '2026-12-24T12:00:00Z';
const MAP_SIDE = 60;
const GROUND = 'meadow green';
const ICON_SIDE = 64;

const peopleId = 'sakura-volk';
const peopleTypeId = 1000;
const peopleName = 'Sakuravolk';
const customSet = customBuildingSetId({ id: peopleId, typeId: peopleTypeId });

interface AtlasStem {
  readonly palette?: unknown;
}
interface AtlasFile {
  readonly stems: Readonly<Record<string, AtlasStem>>;
}

interface ManifestEntry {
  readonly file: string;
  readonly source: string;
  readonly kind: 'body' | 'head' | 'building' | 'picture';
  readonly job?: number;
  readonly part?: 'body' | 'head';
  readonly index?: number;
}

const readJson = <Value>(path: string): Value => JSON.parse(readFileSync(path, 'utf8')) as Value;
const bytesOf = (path: string): Uint8Array => new Uint8Array(readFileSync(path));

const rawIr = readJson<ContentIr>('content/ir.json');
const buildStamp = readJson<{ readonly archiveSha256: string }>('content/build-stamp.json');
const atlases = readJson<AtlasFile>('content/bobs/atlases.json');
const manifest = readJson<ManifestEntry[]>('test-graphics/manifest.json');
const baseContent = parseGeneratedContentSet(rawIr);

const rules = groundRules(
  groundView({
    gfxPatterns: rawIr.gfxPatterns ?? [],
    gfxPatternPointTypes: rawIr.gfxPatternPointTypes ?? [],
    trianglePatternTypes: rawIr.trianglePatternTypes ?? [],
  }),
  rawIr.gfxPatternTransitions ?? [],
);

/** The palettes of every served stem `<source>.<name>` that carries one, in atlas order. */
function palettesFor(source: string): CustomGraphicPalette[] {
  const prefix = `${source.replace(/\.bmd$/i, '')}.`;
  return Object.entries(atlases.stems).flatMap(([stem, entry]) => {
    if (!stem.startsWith(prefix) || typeof entry.palette !== 'string') return [];
    return [{ name: stem.slice(prefix.length), palette: entry.palette }];
  });
}

interface StoredGraphic {
  readonly id: string;
  readonly bytes: Uint8Array;
  readonly entry: ManifestEntry;
}

const stored = new Map<string, StoredGraphic>();
const idByFile = new Map<string, string>();
for (const entry of manifest) {
  const bytes = bytesOf(join('test-graphics', entry.file));
  const id = assetIdOf(bytes);
  const known = [...idByFile.values()].includes(id);
  if (known) throw new Error(`graphic ${entry.file} repeats another file's bytes`);
  idByFile.set(entry.file, id);
  stored.set(entry.file, { id, bytes, entry });
}

function storedGraphic(entry: ManifestEntry): StoredGraphic {
  const found = stored.get(entry.file);
  if (found === undefined) throw new Error(`missing generated graphic ${entry.file}`);
  return found;
}

function graphicOf(entry: ManifestEntry, source: string = entry.source): CustomGraphic {
  const found = storedGraphic(entry);
  const palettes = palettesFor(source);
  if (palettes.length === 0) throw new Error(`no palettes for ${source}`);
  return { asset: found.id, source, palettes, shadow: false };
}

const iconEntry = manifest.find((entry) => entry.kind === 'picture');
if (iconEntry === undefined) throw new Error('manifest has no people icon');
const iconGraphic = storedGraphic(iconEntry);

const usedFiles = new Set<string>();
const slotGraphics = (job: number, part: 'body' | 'head'): ManifestEntry[] =>
  manifest
    .filter((entry) => entry.kind === part && entry.job === job)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

const slots: CustomPeopleArtistSlot[] = [];
const settlerSlots = settlerArtSlots(rawIr, 'viking');
if (settlerSlots.length === 0) throw new Error('viking has no settler-art slots');
for (const slot of settlerSlots) {
  const bodyEntry = manifest.find(
    (candidate) => candidate.kind === 'body' && candidate.source === slot.body.file,
  );
  if (bodyEntry === undefined) throw new Error(`no body graphic for job ${slot.job}`);
  usedFiles.add(bodyEntry.file);
  slots.push({
    job: slot.job,
    part: 'body',
    graphics: [graphicOf(bodyEntry, slot.body.file)],
  });
  if (slot.heads.length === 0) continue;
  const headEntries = slotGraphics(slot.job, 'head');
  if (headEntries.length !== slot.heads.length) {
    throw new Error(`job ${slot.job} has ${headEntries.length} head graphics, expected ${slot.heads.length}`);
  }
  const graphics = headEntries.map((entry, index) => {
    const head = slot.heads[index];
    if (head === undefined) throw new Error(`job ${slot.job} lacks head ${index}`);
    usedFiles.add(entry.file);
    return graphicOf(entry, head.file);
  });
  slots.push({ job: slot.job, part: 'head', graphics });
}

// Vehicles and wonders are not placed by this map; its custom houses cover every ordinary building.
const skippedTypes = new Set(
  (rawIr.buildings ?? []).flatMap((building) =>
    building.typeId !== undefined && (building.kind === 'vehicle' || building.kind === 'wonder')
      ? [building.typeId]
      : [],
  ),
);
const allowed = buildableBuildingTypes(baseContent, 'viking').filter((typeId) => !skippedTypes.has(typeId));
if (allowed.length === 0) throw new Error('viking has no buildable buildings');

const looks: CustomBuildingLook[] = [];
for (const typeId of allowed) {
  const source = buildingGraphicSource(rawIr, 'viking', typeId);
  if (source === null) throw new Error(`building ${typeId} has no base graphic`);
  const entry = manifest.find(
    (candidate) => candidate.kind === 'building' && candidate.source === source.file,
  );
  if (entry === undefined) throw new Error(`no custom graphic for ${source.file}`);
  usedFiles.add(entry.file);
  looks.push({ typeId, custom: graphicOf(entry, source.file) });
}
usedFiles.add(iconEntry.file);

const usedManifest = manifest.filter((entry) => usedFiles.has(entry.file));
const assets = usedManifest.map((entry) => {
  const found = storedGraphic(entry);
  return entry.kind === 'picture'
    ? {
        id: found.id,
        type: 'image/png' as const,
        bytes: found.bytes.length,
        width: ICON_SIDE,
        height: ICON_SIDE,
        label: 'Sakura emblem',
      }
    : { id: found.id, type: 'application/x-bmd' as const, bytes: found.bytes.length };
});

const assetFiles = new Map<string, MapAssetFile>(
  usedManifest.map((entry) => {
    const found = storedGraphic(entry);
    return [
      found.id,
      entry.kind === 'picture'
        ? { type: 'image/png' as const, bytes: found.bytes }
        : { type: 'application/x-bmd' as const, bytes: found.bytes },
    ];
  }),
);

const people: CustomPeople = {
  id: peopleId,
  typeId: peopleTypeId,
  name: peopleName,
  base: 'viking',
  icon: { kind: 'picture', asset: iconGraphic.id },
  names: {
    kind: 'own',
    male: ['Haruto', 'Kenji', 'Taro', 'Ren', 'Daiki', 'Kaito', 'Yuto', 'Riku'],
    female: ['Hana', 'Sakura', 'Yui', 'Mei', 'Aiko', 'Emi', 'Kaori', 'Yuna'],
  },
  settlerArt: { slots },
  buildings: { allowed, looks },
};

const map = blankMap({ width: MAP_SIDE, height: MAP_SIDE }, GROUND, rules, {
  stamp: {
    id: MAP_ID,
    made: { release: RELEASED, at: MADE_AT },
    pack: buildStamp.archiveSha256,
    title: { ...MAP_TITLE },
  },
  language: LANGUAGE,
  kind: 'scenario',
});

const meta = MetaDocument.parse({
  ...map.meta,
  title: { ...MAP_TITLE },
  description: { ...MAP_DESCRIPTION },
  assets,
  peoples: [people],
});

/** The node of the cell `(column, row)` on the half-cell lattice. */
const cellNode = (column: number, row: number): { readonly hx: number; readonly hy: number } => ({
  hx: 2 * column + (row & 1),
  hy: 2 * row,
});

type Unit = ScriptDocument['units'][number];

const building = (id: string, houseType: string, column: number, row: number): Unit => ({
  id,
  kind: 'building',
  ...cellNode(column, row),
  seat: 0,
  houseType,
  set: customSet,
});

const person = (
  id: string,
  column: number,
  row: number,
  profession: 'civilian' | 'soldier',
  sex?: 'female',
): Unit => ({
  id,
  kind: 'person',
  ...cellNode(column, row),
  seat: 0,
  profession,
  ...(sex === undefined ? {} : { sex }),
});

const civilianSexes: readonly ('female' | undefined)[] = [
  'female',
  undefined,
  'female',
  undefined,
  'female',
  undefined,
  'female',
  undefined,
];

const units: Unit[] = [
  // Headquarters at cell (30, 30), farm at (44, 30) and home at (30, 18); their footprints stay apart.
  building('u1', 'headquarters', 30, 30),
  building('u2', 'work_farm_00', 44, 30),
  building('u3', 'home_level_00', 30, 18),
  ...civilianSexes.map((sex, index) => person(`u${4 + index}`, 26 + index, 37, 'civilian', sex)),
  ...Array.from({ length: 6 }, (_, index) => person(`u${12 + index}`, 41 + index, 35, 'soldier')),
];

const script = ScriptDocument.parse({
  ...map.main.script,
  seats: [
    {
      seat: 0,
      control: 'human',
      tribe: peopleId,
      color: 'blue',
      name: 't1',
    },
  ],
  units,
});

const texts = TextsDocument.parse({
  ...map.main.texts,
  texts: {
    t1: { ger: peopleName, eng: 'Sakura People' },
  },
});

const briefing = BriefingDocument.parse(map.main.briefing);
const names = mapContentNamesOf(rawIr);
if (names === null) throw new Error('content/ir.json lacks ground pattern rows');

const metaText = writeMapDocument(MetaDocument, meta);
const terrainText = writeMapDocument(TerrainDocument, encodeTerrain(map.main.terrain));
const scriptText = writeMapDocument(ScriptDocument, script);
const textsText = writeMapDocument(TextsDocument, texts);
const briefingText = writeMapDocument(BriefingDocument, briefing);
const editorText = writeEditorDocument(map.editor);

const files: MapFiles = {
  copy: 'whole',
  documents: {
    meta: metaText,
    terrain: terrainText,
    script: scriptText,
    texts: textsText,
    briefing: briefingText,
  },
  editor: editorText,
  subMaps: new Map(),
  assets: assetFiles,
};

const validation = validateMap(files, names);
if (!validation.ok) {
  console.error(JSON.stringify(validation.refusals, null, 2));
  if (validation.warnings.length > 0) console.error(JSON.stringify(validation.warnings, null, 2));
  process.exit(1);
}
if (validation.warnings.length > 0) {
  console.warn('map warnings:', JSON.stringify(validation.warnings, null, 2));
}

const resolved = resolveCustomPeoples(rawIr, baseContent, [people]);
if (resolved.problems.length > 0) {
  console.error(JSON.stringify(resolved.problems, null, 2));
  process.exit(1);
}

const compiledSettlers = (resolved.ir.jobGraphics ?? []).filter((row) => row.tribe === peopleTypeId);
for (const slot of settlerSlots) {
  const row = compiledSettlers.find((candidate) => candidate.job === slot.job);
  if (row === undefined) throw new Error(`job ${slot.job} did not compile`);
  if (!row.body.startsWith('custom/')) throw new Error(`job ${slot.job} body is not custom`);
  if (slot.heads.length > 0 && row.heads.length !== slot.heads.length) {
    throw new Error(`job ${slot.job} heads did not compile`);
  }
  if (slot.heads.length > 0 && row.heads.some((head) => !head.startsWith('custom/'))) {
    throw new Error(`job ${slot.job} heads are not all custom`);
  }
}

const compiledBuildings = (resolved.ir.buildingBobs ?? []).filter(
  (row) => row.tribeId === peopleTypeId && row.bmd.startsWith('custom/'),
);
for (const typeId of allowed) {
  if (!compiledBuildings.some((row) => row.typeId === typeId)) {
    throw new Error(`building ${typeId} did not compile a custom body`);
  }
}

const fingerprint = mapRulesFingerprint({ terrain: map.main.terrain, script, peoples: meta.peoples }, []);
const indexRow: MapsIndexEntry = ownMapsIndexRow(
  {
    script,
    documents: { meta, texts, briefing },
    content: loweringRowsOf(resolved.ir),
  },
  fingerprint,
);

const mapsDir = 'content/maps';
mkdirSync(mapsDir, { recursive: true });
for (const name of readdirSync(mapsDir)) {
  if (name.startsWith(`${MAP_ID}.`)) unlinkSync(join(mapsDir, name));
}
const documents = new Map<string, string>([
  ['.meta.json', metaText],
  ['.terrain.json', terrainText],
  ['.script.json', scriptText],
  ['.texts.json', textsText],
  ['.briefing.json', briefingText],
  ['.editor.json', editorText],
]);
for (const [suffix, text] of documents) writeFileSync(join(mapsDir, `${MAP_ID}${suffix}`), text);
const zipFiles = new Map<string, Uint8Array>();
for (const [suffix, text] of documents) zipFiles.set(suffix, new TextEncoder().encode(text));
for (const entry of usedManifest) {
  const found = storedGraphic(entry);
  const extension = entry.kind === 'picture' ? '.png' : '.bmd';
  writeFileSync(join(mapsDir, `${MAP_ID}.asset-${found.id}${extension}`), found.bytes);
  zipFiles.set(`.asset-${found.id}${extension}`, found.bytes);
}

const indexPath = 'content/maps-index.json';
const rows = MapsIndex.parse(readJson<unknown[]>(indexPath)).filter((row) => row.id !== MAP_ID);
rows.push(indexRow);
rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
writeFileSync(indexPath, `${JSON.stringify(rows, null, 2)}\n`);

writeFileSync('test-graphics/sakura-test-map.zip', mapZip(MAP_ID, zipFiles));

console.log(`map id: ${MAP_ID}`);
console.log(`custom people: ${peopleName} (${peopleId}, type ${peopleTypeId}, ${allowed.length} buildings)`);
console.log(`custom set: ${customSet}`);
console.log(`custom settler slots: ${slots.length} (${settlerSlots.length} jobs)`);
console.log(`custom building graphics: ${new Set(looks.map((look) => look.custom?.asset)).size} assets`);
console.log(`assets: ${assets.length}, ${assets.reduce((sum, asset) => sum + asset.bytes, 0)} bytes`);
console.log(`index row: ${MAP_ID} in ${indexPath}`);
console.log('zip: test-graphics/sakura-test-map.zip');
