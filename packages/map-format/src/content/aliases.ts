import {
  type ContentNameAliases,
  type ContentNameSpace,
  type CustomItem,
  currentName,
  type MapBalance,
} from '@open-northland/data';
import type { MapDocuments, MapScope } from '../files.js';
import type { ScriptDocument } from '../script/document.js';
import {
  type DecodedTerrain,
  overlayValue,
  type TransitionLayer,
  transitionRef,
} from '../terrain/decoded.js';
import { forEachScriptName } from '../validate/content.js';
import type { ContentNameKind, FindingPath } from '../validate/findings.js';

/**
 * The map-facing names the pack published and then renamed. A map-facing name is never renamed or
 * removed without a row here. A row works as a migration does: every reader of a map gets its
 * documents with the new name, so the editor saves it, and the importer writes it for an original
 * that spells the old one. No published name has been renamed yet.
 */
export const CONTENT_NAME_ALIASES: ContentNameAliases = {};

/** The name space each kind of name a document holds is looked up in; null for a building set, whose
 *  id, like a look's variant, is never renamed, and for a hero, whom the format names itself. */
export const NAME_SPACE: Readonly<Record<ContentNameKind, ContentNameSpace | null>> = {
  tribe: 'tribes',
  species: 'tribes',
  monster: 'monsters',
  profession: 'jobs',
  hero: null,
  good: 'goods',
  vehicle: 'vehicles',
  houseType: 'buildings',
  buildingSet: null,
  landscape: 'landscape',
  pattern: 'patterns',
  experienceTrack: 'experienceTracks',
  palette: 'palettes',
};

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
    const space = NAME_SPACE[kind];
    const now = space === null ? name : currentName(aliases, space, name);
    if (now === name) return;
    // A script document is plain JSON, so a copy through JSON is whole.
    renamed ??= JSON.parse(JSON.stringify(script));
    setAt(renamed, path, now);
  });
  return renamed === undefined ? script : (renamed as ScriptDocument);
}

/**
 * A decoded terrain whose materials, ground patterns, transitions and object types are named as the
 * pack spells them now; the same terrain when it names nothing renamed. A dictionary that then holds
 * a name twice keeps it once, at its first place, and the lanes indexing it follow.
 */
export function currentTerrain(
  terrain: DecodedTerrain,
  aliases: ContentNameAliases = CONTENT_NAME_ALIASES,
): DecodedTerrain {
  if (!holdsAny(aliases)) return terrain;
  const renamed = (space: ContentNameSpace, names: readonly string[]) =>
    dictionary(names.map((name) => currentName(aliases, space, name)));
  const materials = renamed('materials', terrain.materials.names);
  const ground = renamed('patterns', terrain.ground.names);
  const transitions = renamed('transitions', terrain.transitions.names);
  const objects = renamed('landscape', terrain.objects.names);
  const roadKinds = terrain.roads.kinds;
  const roadKindNames = renamed('patterns', roadKinds?.names ?? []);
  const sameNames = (before: readonly string[], after: readonly string[]) =>
    before.length === after.length && before.every((name, at) => name === after[at]);
  if (
    sameNames(terrain.materials.names, materials.names) &&
    sameNames(terrain.ground.names, ground.names) &&
    sameNames(terrain.transitions.names, transitions.names) &&
    sameNames(terrain.objects.names, objects.names) &&
    sameNames(roadKinds?.names ?? [], roadKindNames.names)
  )
    return terrain;
  const [over, under] = terrain.transitions.layers;
  const layer = ({ a, b }: TransitionLayer): TransitionLayer => ({
    a: transitions.remapOverlays(a),
    b: transitions.remapOverlays(b),
  });
  return {
    ...terrain,
    materials: { names: materials.names, cells: materials.remap(terrain.materials.cells) },
    ground: {
      names: ground.names,
      a: ground.remap(terrain.ground.a),
      b: ground.remap(terrain.ground.b),
    },
    transitions: { names: transitions.names, layers: [layer(over), layer(under)] },
    objects: { ...terrain.objects, names: objects.names, types: objects.remap(terrain.objects.types) },
    ...(roadKinds !== undefined && {
      roads: {
        nodes: terrain.roads.nodes,
        kinds: { ...roadKinds, names: roadKindNames.names, values: roadKindNames.remap(roadKinds.values) },
      },
    }),
  };
}

/** A dictionary with each repeated name kept once, at its first place, and the remapping of a lane of
 *  indexes into it, or of overlay values naming its records; the same lane when nothing repeats. */
function dictionary(spelled: readonly string[]) {
  const names: string[] = [];
  const first = new Map<string, number>();
  const place = spelled.map((name) => {
    const known = first.get(name);
    if (known !== undefined) return known;
    first.set(name, names.length);
    names.push(name);
    return names.length - 1;
  });
  const repeats = names.length < spelled.length;
  const index = (at: number): number => place[at] ?? at;
  return {
    names,
    remap: (lane: Uint16Array): Uint16Array => (repeats ? lane.map(index) : lane),
    remapOverlays: (lane: Uint16Array): Uint16Array =>
      repeats
        ? lane.map((value) => {
            const ref = transitionRef(value);
            return ref === undefined ? value : overlayValue(index(ref.record), ref.pair);
          })
        : lane,
  };
}

/** Whether a stored document's text may hold a name `aliases` renames, by its JSON string: a save then
 *  writes every document, as over a lifted map, so the stored map holds current names alone. */
export function mayHoldRenamedName(text: string, aliases: ContentNameAliases): boolean {
  return Object.values(aliases).some((table) =>
    Object.keys(table ?? {}).some((old) => text.includes(JSON.stringify(old))),
  );
}

/** A balance override with every people, building and good name spelled as the pack spells it now;
 *  the same override when it names nothing renamed. */
function currentBalance(balance: MapBalance, aliases: ContentNameAliases): MapBalance {
  let renamed = false;
  const spell = (space: ContentNameSpace, name: string): string => {
    const now = currentName(aliases, space, name);
    if (now !== name) renamed = true;
    return now;
  };
  const weapons = balance.weapons?.map((weapon) => {
    const tribe = spell('tribes', weapon.tribe);
    return tribe === weapon.tribe ? weapon : { ...weapon, tribe };
  });
  const buildings = balance.buildings?.map((building) => {
    const house = spell('buildings', building.house);
    const construction = building.construction?.map((item) => {
      const good = spell('goods', item.good);
      return good === item.good ? item : { ...item, good };
    });
    if (house === building.house && construction === building.construction) return building;
    return {
      ...building,
      house,
      ...(construction === undefined ? {} : { construction }),
    };
  });
  if (!renamed) return balance;
  return {
    ...balance,
    ...(weapons === undefined ? {} : { weapons }),
    ...(buildings === undefined ? {} : { buildings }),
  };
}

/** A custom item list with every content good name it holds spelled as the pack spells it now;
 *  the same list when it names nothing renamed. */
function currentItems(items: CustomItem[], aliases: ContentNameAliases): CustomItem[] {
  let renamed = false;
  const spell = (space: ContentNameSpace, name: string): string => {
    const now = currentName(aliases, space, name);
    if (now !== name) renamed = true;
    return now;
  };
  const next = items.map((item) => {
    const base = spell('goods', item.base);
    const icon =
      item.icon.kind === 'good' ? { ...item.icon, good: spell('goods', item.icon.good) } : item.icon;
    const ground =
      item.ground?.kind === 'good' ? { ...item.ground, good: spell('goods', item.ground.good) } : item.ground;
    if (base === item.base && icon === item.icon && ground === item.ground) return item;
    return { ...item, base, icon, ...(ground === undefined ? {} : { ground }) };
  });
  return renamed ? next : items;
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
  const items = map.meta.items === undefined ? undefined : currentItems(map.meta.items, aliases);
  const balance = map.meta.balance === undefined ? undefined : currentBalance(map.meta.balance, aliases);
  const renamedItems = items !== undefined && items !== map.meta.items;
  const renamedBalance = balance !== undefined && balance !== map.meta.balance;
  const meta =
    !renamedItems && !renamedBalance
      ? map.meta
      : {
          ...map.meta,
          ...(renamedItems ? { items } : {}),
          ...(renamedBalance ? { balance } : {}),
        };
  return {
    ...map,
    ...(meta === map.meta ? {} : { meta }),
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
