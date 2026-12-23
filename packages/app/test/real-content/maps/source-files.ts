import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MapsIndex } from '@open-northland/data';
import { MetaDocument, mapIdOfStem } from '@open-northland/map-format';
import { contentDir, mapsDir, servedStem } from '../helpers.js';

/** The data pack's trees, as docs/DATA-PACK.md lays them out. */
const BASE_DIR = 'base';
const CAMPAIGNS_DIR = 'campaigns';
const CAMPAIGN_FILE = 'campaign.json';
const CAMPAIGN_MAPS_DIR = 'maps';
/** Where the pack carries its maps in the map format and its fixed copies of shipped maps, which the
 *  pipeline serves unconverted. */
const FORMAT_MAP_DIRS = ['maps/format/', 'maps/replacements/'];
const REPLACEMENTS_DIR = 'maps/replacements/';

interface CampaignFiles {
  readonly maps: readonly { readonly id: string; readonly shared: Readonly<Record<string, string>> }[];
}

/** The unpacked data pack the maps under test were converted from: `npm run test:pipeline` names it in
 *  `ON_DATA_ROOT`. Undefined without it, where a check against the original's files skips. */
export function packRoot(): string | undefined {
  const root = process.env.ON_DATA_ROOT;
  return root !== undefined && existsSync(root) ? root : undefined;
}

/** The pack's copy of `file` (a lower-case name of a map folder) of the map recorded as converted from
 *  `folder`; undefined when the map has none. */
export function sourceFile(root: string, folder: string, file: string): string | undefined {
  const [namespace, campaign = '', map = ''] = folder.split('/');
  if (namespace === CAMPAIGNS_DIR) {
    const dir = join(root, CAMPAIGNS_DIR, campaign);
    const files = JSON.parse(readFileSync(join(dir, CAMPAIGN_FILE), 'utf8')) as CampaignFiles;
    const shared = files.maps.find(({ id }) => id === map)?.shared[file];
    return shared === undefined ? undefined : join(dir, CAMPAIGN_MAPS_DIR, map, shared);
  }
  const dir = join(root, BASE_DIR, folder);
  const name = readdirSync(dir).find((entry) => entry.toLowerCase() === file);
  return name === undefined ? undefined : join(dir, name);
}

function servedIndex(): MapsIndex {
  return MapsIndex.parse(JSON.parse(readFileSync(resolve(contentDir(), 'maps-index.json'), 'utf8')));
}

/** The source folder of each served map and sub-map the pipeline converted: a map's meta records its
 *  own, and the listing row of a map that joined sub-maps records theirs. */
export function sourceFolders(stems: readonly string[]): ReadonlyMap<string, string> {
  const index = servedIndex();
  const folders = new Map(
    index.flatMap((entry) =>
      (entry.joined?.subMaps ?? []).map(({ id, folder }) => [servedStem(entry.id, id), folder] as const),
    ),
  );
  for (const stem of convertedStems(stems)) {
    if (mapIdOfStem(stem) !== stem) continue;
    const { origin } = MetaDocument.parse(
      JSON.parse(readFileSync(resolve(mapsDir(), `${stem}.meta.json`), 'utf8')),
    );
    if (origin.kind === 'original' && origin.folder !== undefined) folders.set(stem, origin.folder);
  }
  return folders;
}

/** The ids of the maps served from a fixed copy in the pack: the import still converts the map each
 *  replaces, which no longer ships. */
export function replacedMapIds(): ReadonlySet<string> {
  return new Set(
    servedIndex()
      .filter((entry) => entry.provenance?.folder.startsWith(REPLACEMENTS_DIR) === true)
      .map((entry) => entry.id),
  );
}

/** The stems of `stems` the pipeline converted, which the import's reports and the original's files
 *  cover: every map's and sub-map's but those of a map the pack carries in the format, a fixed copy
 *  of a shipped map among them. */
export function convertedStems(stems: readonly string[]): string[] {
  const inFormat = new Set(
    servedIndex()
      .filter((entry) => FORMAT_MAP_DIRS.some((dir) => entry.provenance?.folder.startsWith(dir) === true))
      .map((entry) => entry.id),
  );
  return stems.filter((stem) => !inFormat.has(mapIdOfStem(stem)));
}
