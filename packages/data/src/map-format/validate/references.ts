import type { Asset } from '../assets.js';
import type { ComputerSeat } from '../computer.js';
import type { MapDocuments } from '../files.js';
import type { LineValue } from '../lines.js';
import type { Group, ScriptDocument, Unit } from '../script.js';
import { type FindingDocument, type FindingPath, Findings, type MapRefusal, refusal } from './findings.js';
import { forEachRuleLine, storedIn } from './lines.js';
import type { ValidatedScope } from './scope.js';

/** What a line's field names by id. */
type Target = 'place' | Group['kind'] | 'rule' | 'text' | 'page' | 'tribute' | 'signal' | 'subMap';

const LINE_TARGETS: Readonly<Partial<Record<LineValue, Target>>> = {
  point: 'place',
  area: 'place',
  areaOrWholeMap: 'place',
  square: 'place',
  people: 'people',
  peopleOrKeep: 'people',
  vehicles: 'vehicles',
  buildings: 'buildings',
  animals: 'animals',
  rule: 'rule',
  text: 'text',
  page: 'page',
  tribute: 'tribute',
  signal: 'signal',
  map: 'subMap',
};
/** The values a reference field holds in place of an id. */
const NAMED_FORMS: ReadonlySet<unknown> = new Set(['untagged', 'keep', 'wholeMap']);
/** The group kind a unit of each kind belongs to; a signpost joins none. */
const UNIT_GROUPS: Readonly<Partial<Record<Unit['kind'], Group['kind']>>> = {
  building: 'buildings',
  person: 'people',
  animal: 'animals',
  vehicle: 'vehicles',
};
const PICTURE: Asset['type'] = 'image/png';
const RECORDING: Asset['type'] = 'audio/ogg';
const PICTURE_SUFFIX = '.png';

/** Whether a slot that reads `expected` groups takes a group of `kind`: a slot reading animals also
 *  takes a `buildings` group, since the two share their numbers, and only warns. */
function slotTakesGroup(expected: Group['kind'], kind: Group['kind']): boolean {
  return kind === expected || (expected === 'animals' && kind === 'buildings');
}

/**
 * Stage 6: every id a document names exists in its scope and is of the kind the field takes, and no
 * field of a typed line or a computer seat is null. A script names its own strings and briefing and
 * the map's assets and sub-maps.
 */
export function referenceRefusals(
  map: MapDocuments,
  scopes: readonly ValidatedScope[],
): Findings<MapRefusal> {
  const refusals = new Findings<MapRefusal>();
  const assets = new Map(map.meta.assets.map((asset) => [asset.id, asset.type]));
  const subMaps = new Set<string>(map.meta.subMaps.map((subMap) => subMap.id));
  for (const { at, path, id, type } of assetReferences(map, scopes)) {
    const found = assets.get(id);
    if (found === undefined) refusals.push(refusal('references.dangling', at, path, { id }));
    else if (found !== type)
      refusals.push(refusal('references.wrongKind', at, path, { id, expected: type, found }));
  }

  for (const { subMap, documents, ids } of scopes) {
    const { script, briefing } = documents;
    const at: FindingDocument = { document: 'script', subMap };
    const known = (path: FindingPath, id: string | undefined, declared: { has(id: string): boolean }) => {
      if (id !== undefined && !declared.has(id))
        refusals.push(refusal('references.dangling', at, path, { id }));
    };
    const ofKind = <Kind extends string>(
      path: FindingPath,
      id: string | undefined,
      declared: ReadonlyMap<string, Kind>,
      takes: (found: Kind) => boolean,
      expected: Kind,
    ) => {
      if (id === undefined) return;
      const found = declared.get(id);
      if (found === undefined) refusals.push(refusal('references.dangling', at, path, { id }));
      else if (!takes(found))
        refusals.push(refusal('references.wrongKind', at, path, { id, expected, found }));
    };
    const unit = (path: FindingPath, id: string, kind: Unit['kind']) =>
      ofKind(path, id, ids.units, (found) => found === kind, kind);
    /** Null is a field the author has not filled; any other value goes to `check`. */
    const filled = <Value>(path: FindingPath, value: Value | null, check: (value: Value) => void) => {
      if (value === null) refusals.push(refusal('references.emptyField', at, path, {}));
      else check(value);
    };
    const named = (path: FindingPath, target: Target, id: string) => {
      if (target === 'place') known(path, id, ids.places);
      else if (target === 'rule') known(path, id, ids.rules);
      else if (target === 'text') known(path, id, ids.texts);
      else if (target === 'page') known(path, id, ids.pages);
      else if (target === 'tribute') known(path, id, ids.tributes);
      else if (target === 'signal') known(path, id, ids.signals);
      else if (target === 'subMap') known(path, id, subMaps);
      else ofKind(path, id, ids.groups, (found) => slotTakesGroup(target, found), target);
    };

    for (const [index, row] of script.seats.entries()) {
      known(['seats', index, 'name'], row.name, ids.texts);
      known(['seats', index, 'shortName'], row.shortName, ids.texts);
    }
    for (const [index, group] of script.groups.entries()) {
      if (group.kind === 'people') known(['groups', index, 'name'], group.name, ids.texts);
    }
    unitReferences(script, unit, (path, id, kind) =>
      ofKind(path, id, ids.groups, (found) => found === kind, kind),
    );
    forEachRuleLine(script, ({ path, line, fields }) => {
      for (const field of fields) {
        const target = LINE_TARGETS[field.value];
        filled([...path, field.name], storedIn(line, field.name), (value) => {
          if (target !== undefined && typeof value === 'string' && !NAMED_FORMS.has(value)) {
            named([...path, field.name], target, value);
          }
        });
      }
    });
    for (const [folderAt, folder] of script.folders.entries()) {
      for (const [ruleAt, rule] of folder.rules.entries()) {
        known(['folders', folderAt, 'rules', ruleAt, 'goalText'], rule.goalText, ids.texts);
      }
    }
    for (const [index, computer] of script.computer.entries()) {
      for (const reference of computerReferences(computer)) {
        const path = ['computer', index, ...reference.path];
        if (reference.names === 'group') known(path, reference.value, ids.groups);
        else if (reference.names === 'condition') filled(path, reference.value, () => {});
        else filled(path, reference.value, (place) => named(path, 'place', place));
      }
    }
    for (const { path, id } of moduleTexts(script.modules)) known(['modules', ...path], id, ids.texts);

    const pages: FindingDocument = { document: 'briefing', subMap };
    for (const [pageAt, page] of briefing.pages.entries()) {
      if (!('layout' in page)) continue;
      for (const [blockAt, block] of page.layout.entries()) {
        if ((block.kind === 'title' || block.kind === 'body') && !ids.texts.has(block.text)) {
          const path = ['pages', pageAt, 'layout', blockAt, 'text'];
          refusals.push(refusal('references.dangling', pages, path, { id: block.text }));
        }
      }
    }
  }
  return refusals;
}

/** A place that names an asset, and the type of asset it takes. */
export interface AssetReference {
  readonly at: FindingDocument;
  readonly path: FindingPath;
  readonly id: string;
  readonly type: Asset['type'];
}

/** Every asset the map names: its menu picture, and the pictures and recordings of its pages. A
 *  converted page names a picture by its file, `<assetId>.png`. */
export function assetReferences(map: MapDocuments, scopes: readonly ValidatedScope[]): AssetReference[] {
  const references: AssetReference[] = [];
  if (map.meta.picture !== undefined) {
    references.push({
      at: { document: 'meta', subMap: null },
      path: ['picture'],
      id: map.meta.picture,
      type: PICTURE,
    });
  }
  for (const { subMap, documents } of scopes) {
    const at: FindingDocument = { document: 'briefing', subMap };
    for (const [pageAt, page] of documents.briefing.pages.entries()) {
      const path = ['pages', pageAt];
      if ('layout' in page) {
        for (const [blockAt, block] of page.layout.entries()) {
          if (block.kind === 'picture') {
            references.push({
              at,
              path: [...path, 'layout', blockAt, 'asset'],
              id: block.asset,
              type: PICTURE,
            });
          } else if (block.kind === 'voice') {
            for (const [language, id] of Object.entries(block.assets)) {
              references.push({
                at,
                path: [...path, 'layout', blockAt, 'assets', language],
                id,
                type: RECORDING,
              });
            }
          }
        }
        continue;
      }
      for (const [language, blocks] of Object.entries(page.converted)) {
        for (const [blockAt, block] of blocks.entries()) {
          if (block.kind !== 'picture') continue;
          const id = block.file.slice(0, -PICTURE_SUFFIX.length);
          references.push({ at, path: [...path, 'converted', language, blockAt, 'file'], id, type: PICTURE });
        }
      }
      for (const [language, clips] of Object.entries(page.voices ?? {})) {
        for (const [clip, id] of Object.entries(clips)) {
          references.push({ at, path: [...path, 'voices', language, clip], id, type: RECORDING });
        }
      }
    }
  }
  return references;
}

/** A unit's group, the buildings a person is attached to, the vehicle it crews, and the family links. */
function unitReferences(
  script: ScriptDocument,
  unit: (path: FindingPath, id: string, kind: Unit['kind']) => void,
  group: (path: FindingPath, id: string | undefined, kind: Group['kind']) => void,
): void {
  for (const [index, placed] of script.units.entries()) {
    const path = ['units', index];
    const joins = UNIT_GROUPS[placed.kind];
    if (placed.kind !== 'signpost' && joins !== undefined) group([...path, 'group'], placed.group, joins);
    if (placed.kind !== 'person') continue;
    for (const [at, id] of (placed.attachedTo ?? []).entries())
      unit([...path, 'attachedTo', at], id, 'building');
    if (placed.crews !== undefined) unit([...path, 'crews', 'vehicle'], placed.crews.vehicle, 'vehicle');
  }
  for (const [index, family] of script.families.entries()) {
    const path = ['families', index];
    unit([...path, 'woman'], family.woman, 'person');
    if (family.kind === 'marry') unit([...path, 'man'], family.man, 'person');
    else unit([...path, 'child'], family.child, 'person');
  }
}

/**
 * What a computer seat's program names. A place and a condition may be null, a field the author has
 * not filled; a filled condition is a slot number the game addresses directly, so it resolves to
 * nothing. The kind of group a created creature joins is not fixed, so a group only has to exist.
 */
type ComputerReference =
  | { readonly path: FindingPath; readonly names: 'place'; readonly value: string | null }
  | { readonly path: FindingPath; readonly names: 'condition'; readonly value: number | string | null }
  | { readonly path: FindingPath; readonly names: 'group'; readonly value: string };

function computerReferences(computer: ComputerSeat): ComputerReference[] {
  const references: ComputerReference[] = [];
  const place = (path: FindingPath, value: string | null) => references.push({ path, names: 'place', value });
  const condition = (path: FindingPath, value: number | string | null) =>
    references.push({ path, names: 'condition', value });
  if (computer.defaultPosition !== undefined) place(['defaultPosition'], computer.defaultPosition);
  for (const [index, row] of computer.conditions.entries()) {
    if ('area' in row) place(['conditions', index, 'area'], row.area);
    if (row.kind !== 'onConditions') continue;
    for (const [at, slot] of row.slots.entries()) condition(['conditions', index, 'slots', at], slot);
  }
  for (const [index, task] of computer.tasks.entries()) {
    condition(['tasks', index, 'condition'], task.condition);
    if ('area' in task) place(['tasks', index, 'area'], task.area);
    if ('rally' in task) place(['tasks', index, 'rally'], task.rally);
    if (task.kind !== 'createCreatures') continue;
    place(['tasks', index, 'point'], task.point);
    if (task.group !== undefined) {
      references.push({ path: ['tasks', index, 'group'], names: 'group', value: task.group });
    }
  }
  return references;
}

/** Every text the modules name: their notices' lines and their heroes' names. */
function moduleTexts(
  modules: ScriptDocument['modules'],
): { readonly path: FindingPath; readonly id: string }[] {
  const { siege, gearSchedule, heroes } = modules;
  const notice = (
    path: FindingPath,
    value: { readonly title: string; readonly detail?: string | undefined } | undefined,
  ) =>
    value === undefined
      ? []
      : [
          { path: [...path, 'title'], id: value.title },
          ...(value.detail === undefined ? [] : [{ path: [...path, 'detail'], id: value.detail }]),
        ];
  return [
    ...notice(['siege', 'attacks', 'notice'], siege?.attacks.notice),
    ...(siege?.attacks.launches ?? []).flatMap((launch, at) =>
      notice(['siege', 'attacks', 'launches', at, 'notice'], launch.notice),
    ),
    ...notice(['siege', 'landings', 'notice'], siege?.landings?.notice),
    ...(gearSchedule?.steps ?? []).flatMap((step, at) =>
      notice(['gearSchedule', 'steps', at, 'notice'], step.notice),
    ),
    ...(heroes?.placed ?? []).flatMap((hero, at) =>
      hero.name === undefined ? [] : [{ path: ['heroes', 'placed', at, 'name'], id: hero.name }],
    ),
  ];
}
