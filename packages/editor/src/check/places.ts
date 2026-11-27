import type {
  FindingPlace,
  GroupId,
  PageId,
  RuleId,
  ScriptDocument,
  SubMapId,
  TextId,
} from '@open-northland/data/map-format';
import type { CatalogueText, MapContent, MapScopeModel, StageId } from '../model/index.js';
import type { NodeAt } from './checker.js';
import type { AddonName, Fix, FixPlace } from './fix.js';
import type { ProblemSubject } from './subject.js';

type Rule = ScriptDocument['folders'][number]['rules'][number];
type Place = ScriptDocument['places'][number];
type Group = ScriptDocument['groups'][number];

/** What a finding of the format's validator is about, found from the path it names. */
export interface Located {
  readonly subject: ProblemSubject;
  /** The stage that edits the value the path names. */
  readonly stage: StageId;
  /** Where its fix lands; null where no stage shows it. */
  readonly to: FixPlace | null;
  /** Its node on the map, which the view moves to. */
  readonly node?: NodeAt;
}

/** The script's lists the Gracze stage edits; every other list of the script is a rule's. */
const PLAYERS_LISTS: ReadonlySet<string> = new Set([
  'seats',
  'relations',
  'relationLocks',
  'lobby',
  'computer',
  'start',
  'families',
  'units',
]);
/** The fixes that need a stage that shows the main map alone: Reguły and Gracze. */
const MAIN_MAP_FIXES: ReadonlySet<FixPlace['kind']> = new Set([
  'rule',
  'ending',
  'addon',
  'group',
  'place',
  'seat',
  'plan',
  'players',
  'unit',
  'map',
]);
const LINE_LISTS = ['conditions', 'actions'] as const;
const MAP: ProblemSubject['thing'] = { kind: 'map' };

/** Where `at` lies in `map`: its subject, its stage, and the control that fixes it. A path the map no
 *  longer holds, as of a check made before the last edit, still names its stage. */
export function locate(map: MapContent, at: FindingPlace): Located {
  const subMap = at.subMap === null ? null : (at.subMap as SubMapId);
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  const found = scope === undefined ? null : located(map, scope, at);
  const whole = { subject: { subMap, thing: MAP }, stage: stageOfDocument(at), to: null };
  if (found === null) return whole;
  // The stages that fix these show the main map alone.
  if (subMap !== null && found.to !== null && MAIN_MAP_FIXES.has(found.to.kind))
    return { ...found, to: null };
  return found;
}

function stageOfDocument({ document, path }: FindingPlace): StageId {
  const [list] = path;
  switch (document) {
    case 'terrain':
      return list === 'objects' ? 'objects' : 'terrain';
    case 'script':
      return typeof list === 'string' && PLAYERS_LISTS.has(list) ? 'players' : 'rules';
    case 'meta':
    case 'strings':
    case 'briefing':
      return 'texts';
    case null:
      return 'check';
  }
}

function located(map: MapContent, scope: MapScopeModel, at: FindingPlace): Located | null {
  const { subMap } = scope;
  const [list, row] = at.path;
  const subject = (thing: ProblemSubject['thing']): ProblemSubject => ({ subMap, thing });
  const stage = stageOfDocument(at);
  switch (at.document) {
    case 'script':
      return scriptPlace(scope.script, at.path, subject, stage);
    case 'strings':
      return list === 'texts' && typeof row === 'string'
        ? {
            subject: subject({ kind: 'id', id: row as TextId }),
            stage,
            to: { kind: 'text', subMap, text: row as TextId },
          }
        : null;
    case 'briefing': {
      const page = list === 'pages' && typeof row === 'number' ? scope.briefing.pages[row] : undefined;
      if (page === undefined) return null;
      return {
        subject: subject({ kind: 'id', id: page.id }),
        stage,
        to: { kind: 'page', subMap, page: page.id as PageId },
      };
    }
    case 'meta':
      return metaPlace(map, at.path);
    case 'terrain':
    case null:
      return null;
  }
}

function metaPlace(map: MapContent, path: FindingPlace['path']): Located | null {
  const [field, row] = path;
  const whole = { subMap: null, thing: MAP };
  switch (field) {
    case 'title':
    case 'description':
      return { subject: whole, stage: 'texts', to: { kind: 'description' } };
    case 'assets': {
      const asset = typeof row === 'number' ? map.meta.assets[row] : undefined;
      return asset === undefined
        ? null
        : {
            subject: { subMap: null, thing: { kind: 'asset', asset: asset.id } },
            stage: 'texts',
            to: { kind: 'file', asset: asset.id },
          };
    }
    case 'ending':
      return { subject: whole, stage: 'rules', to: { kind: 'ending' } };
    case 'listing':
      return { subject: whole, stage: 'rules', to: { kind: 'addon', addon: 'mode' } };
    default:
      return null;
  }
}

function scriptPlace(
  script: ScriptDocument,
  path: FindingPlace['path'],
  subject: (thing: ProblemSubject['thing']) => ProblemSubject,
  stage: StageId,
): Located | null {
  const [list, row, ...rest] = path;
  const at = typeof row === 'number' ? row : -1;
  switch (list) {
    case 'folders': {
      const [, ruleAt, lineList, lineAt] = rest;
      const rule = typeof ruleAt === 'number' ? script.folders[at]?.rules[ruleAt] : undefined;
      if (rule === undefined) return null;
      const line = LINE_LISTS.find((name) => name === lineList);
      const to: FixPlace =
        line === undefined || typeof lineAt !== 'number'
          ? { kind: 'rule', rule: rule.id }
          : { kind: 'rule', rule: rule.id, line: { list: line, index: lineAt } };
      return { subject: subject({ kind: 'id', id: rule.id }), stage, to };
    }
    case 'seats': {
      const seat = script.seats[at]?.seat;
      if (seat === undefined) return { subject: subject(MAP), stage, to: { kind: 'players' } };
      return { subject: subject({ kind: 'seat', seat }), stage, to: { kind: 'seat', seat } };
    }
    case 'computer': {
      const seat = script.computer[at]?.seat;
      if (seat === undefined) return null;
      return { subject: subject({ kind: 'seat', seat }), stage, to: { kind: 'plan', seat, path: rest } };
    }
    case 'units': {
      const unit = script.units[at];
      if (unit === undefined) return null;
      const owner = unit.seat === 'wild' ? 'objects' : 'players';
      return {
        subject: subject({ kind: 'id', id: unit.id }),
        stage: owner,
        to: { kind: 'unit', unit: unit.id, stage: owner },
        node: { hx: unit.hx, hy: unit.hy },
      };
    }
    case 'places': {
      const place = script.places[at];
      if (place === undefined) return null;
      return {
        subject: subject({ kind: 'id', id: place.id }),
        stage,
        to: { kind: 'place', place: place.id },
        node: { hx: place.hx, hy: place.hy },
      };
    }
    case 'groups': {
      const group = script.groups[at];
      return group === undefined
        ? null
        : {
            subject: subject({ kind: 'id', id: group.id }),
            stage,
            to: { kind: 'group', group: group.id as GroupId },
          };
    }
    case 'modules':
      return typeof row === 'string' && isAddon(script, row)
        ? { subject: subject(MAP), stage, to: { kind: 'addon', addon: row } }
        : null;
    case 'goals':
      return { subject: subject(MAP), stage, to: { kind: 'ending' } };
    case 'start': {
      const [kind, entry] = [row, rest[0]];
      const holder = kind === 'papers' || kind === 'permissions' ? script.start[kind] : undefined;
      const seat = typeof entry === 'number' ? holder?.[entry]?.seat : undefined;
      if (typeof seat !== 'number') return null;
      return { subject: subject({ kind: 'seat', seat }), stage, to: { kind: 'seat', seat } };
    }
    default:
      return typeof list === 'string' && PLAYERS_LISTS.has(list)
        ? { subject: subject(MAP), stage, to: { kind: 'players' } }
        : null;
  }
}

function isAddon(script: ScriptDocument, name: string): name is Exclude<AddonName, 'mode'> {
  return Object.hasOwn(script.modules, name);
}

/** The control that leads to `to`, named after the fix: one that fills an empty field, or one that
 *  shows the thing. */
export function fixAt(map: MapContent, to: FixPlace, fills: boolean): Fix {
  return { label: labelOf(map, to, fills), to };
}

function labelOf(map: MapContent, to: FixPlace, fills: boolean): CatalogueText {
  const text = (key: string, params: CatalogueText['params'] = {}): CatalogueText => ({
    key: `check.fix.${key}`,
    params,
  });
  const { script } = map.main;
  switch (to.kind) {
    case 'rule': {
      const found = ruleAt(script, to.rule);
      const number = found === undefined ? 0 : found.run + 1;
      const label = found?.rule.label;
      if (to.line !== undefined) {
        const key = fills ? `fill.${to.line.list}` : `line.${to.line.list}`;
        return text(key, { number, index: to.line.index + 1 });
      }
      return label === undefined ? text('rule', { number }) : text('namedRule', { number, label });
    }
    case 'group': {
      const group: Group | undefined = byId(script.groups).get(to.group);
      if (group?.label !== undefined) return text('namedGroup', { label: group.label });
      return text('group', { number: group?.number ?? 0 });
    }
    case 'place': {
      const place: Place | undefined = byId(script.places).get(to.place);
      if (place?.label !== undefined) return text('namedPlace', { label: place.label });
      return text('place', { x: place?.hx ?? 0, y: place?.hy ?? 0 });
    }
    case 'seat':
      return text('seat', { seat: to.seat });
    case 'plan':
      return text(fills ? 'fillPlan' : 'plan', { seat: to.seat });
    case 'addon':
      return text(`addon.${to.addon}`);
    case 'text':
    case 'page':
    case 'missingTexts':
    case 'map':
    case 'unit':
    case 'ending':
    case 'players':
    case 'description':
    case 'file':
      return text(to.kind);
  }
}

/** Each list's rows by id, made once a list: a check names many things of one list. */
const ids = new WeakMap<readonly { readonly id: string }[], ReadonlyMap<string, unknown>>();

function byId<Row extends { readonly id: string }>(rows: readonly Row[]): ReadonlyMap<string, Row> {
  let held = ids.get(rows);
  if (held === undefined) {
    held = new Map(rows.map((row) => [row.id, row]));
    ids.set(rows, held);
  }
  // The map was made of these rows.
  return held as ReadonlyMap<string, Row>;
}

/** Each script's rules by id with their run index, made once a list of folders. */
const runs = new WeakMap<ScriptDocument['folders'], ReadonlyMap<string, IndexedRule>>();

interface IndexedRule {
  readonly rule: Rule;
  readonly run: number;
}

/** A rule of `script` and its run index, the number the author sees less one. */
export function ruleAt(script: ScriptDocument, id: RuleId): IndexedRule | undefined {
  let held = runs.get(script.folders);
  if (held === undefined) {
    const rules = script.folders.flatMap((folder) => folder.rules);
    held = new Map(rules.map((rule, run) => [rule.id, { rule, run }]));
    runs.set(script.folders, held);
  }
  return held.get(id);
}
