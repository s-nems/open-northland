import type { MapContentNames } from './content-names.js';
import type { MapDocuments, MapScope } from './files.js';
import type { ScriptDocument } from './script.js';
import type { DecodedTerrain } from './terrain-lanes.js';
import { forEachScriptName } from './validate/content.js';
import type { ContentNameKind, FindingPath } from './validate/findings.js';

/** The pack's name spaces a map names content in, as the names view lists them; a species is a tribe. */
export type ContentNameSpace = Exclude<
  keyof MapContentNames,
  'species' | 'materials' | 'equipment' | 'bodies'
>;

/** Names a map may hold that the pack spells otherwise now, by name space, each to its spelling now. */
export type ContentNameAliases = { readonly [Space in ContentNameSpace]?: Readonly<Record<string, string>> };

/**
 * The map-facing names the pack published and then renamed. A map-facing name is never renamed or
 * removed without a row here: validation accepts the old name and lowering writes the new one, so a
 * map saved before the rename loads unchanged, and the content joins resolve it for a converted
 * original that spells it so. No published name has been renamed yet.
 */
export const CONTENT_NAME_ALIASES: ContentNameAliases = {};

/** The name space each kind of name a document holds is looked up in. */
export const NAME_SPACE: Readonly<Record<ContentNameKind, ContentNameSpace>> = {
  tribe: 'tribes',
  species: 'tribes',
  job: 'jobs',
  good: 'goods',
  vehicle: 'vehicles',
  houseType: 'buildings',
  house: 'houses',
  landscape: 'landscape',
  pattern: 'patterns',
  experienceTrack: 'experienceTracks',
  palette: 'palettes',
};

/** `name` of `space` as the pack spells it now. */
export function currentName(aliases: ContentNameAliases, space: ContentNameSpace, name: string): string {
  return aliases[space]?.[name] ?? name;
}

const holdsAny = (aliases: ContentNameAliases): boolean =>
  Object.values(aliases).some((table) => Object.keys(table ?? {}).length > 0);

/** A script document with every content name it holds spelled as the pack spells it now; the same
 *  document when it names nothing renamed. */
export function currentScript(
  script: ScriptDocument,
  aliases: ContentNameAliases = CONTENT_NAME_ALIASES,
): ScriptDocument {
  if (!holdsAny(aliases)) return script;
  let renamed: unknown;
  forEachScriptName(script, ({ kind, name, path }) => {
    const now = currentName(aliases, NAME_SPACE[kind], name);
    if (now === name) return;
    // A script document is plain JSON, so a copy through JSON is whole.
    renamed ??= JSON.parse(JSON.stringify(script));
    setAt(renamed, path, now);
  });
  return renamed === undefined ? script : (renamed as ScriptDocument);
}

/** A decoded terrain whose ground patterns, transitions and object types are named as the pack spells
 *  them now. */
export function currentTerrain(
  terrain: DecodedTerrain,
  aliases: ContentNameAliases = CONTENT_NAME_ALIASES,
): DecodedTerrain {
  if (!holdsAny(aliases)) return terrain;
  const now = (space: ContentNameSpace) => (name: string) => currentName(aliases, space, name);
  return {
    ...terrain,
    ground: { ...terrain.ground, names: terrain.ground.names.map(now('patterns')) },
    transitions: { ...terrain.transitions, names: terrain.transitions.names.map(now('transitions')) },
    objects: { ...terrain.objects, names: terrain.objects.names.map(now('landscape')) },
  };
}

/** A map's documents with every content name spelled as the pack spells it now. */
export function currentNames(
  map: MapDocuments,
  aliases: ContentNameAliases = CONTENT_NAME_ALIASES,
): MapDocuments {
  if (!holdsAny(aliases)) return map;
  const scope = (documents: MapScope): MapScope => ({
    ...documents,
    script: currentScript(documents.script, aliases),
    terrain: currentTerrain(documents.terrain, aliases),
  });
  return {
    ...map,
    main: scope(map.main),
    subMaps: new Map([...map.subMaps].map(([subMap, documents]) => [subMap, scope(documents)])),
  };
}

/** Writes `value` at `path` inside a JSON copy that holds the path. */
function setAt(root: unknown, path: FindingPath, value: string): void {
  const last = path.at(-1);
  let at = root;
  for (const key of path.slice(0, -1)) at = isContainer(at) ? at[key] : undefined;
  if (!isContainer(at) || last === undefined) throw new Error(`no name at ${path.join('.')}`);
  at[last] = value;
}

function isContainer(value: unknown): value is Record<string | number, unknown> {
  return typeof value === 'object' && value !== null;
}
