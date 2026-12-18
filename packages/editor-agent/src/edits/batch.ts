import type { Language, SubMapId } from '@open-northland/data';
import type { Finding } from '@open-northland/editor/check';
import {
  type EditableMeta,
  type EditorDocument,
  freeId,
  type MapContent,
  type ScopeDocuments,
} from '@open-northland/editor/model';
import {
  type ActionKind,
  countersInReach,
  type GroupKind,
  ownGroups,
  type ScriptIndex,
  scriptIndex,
} from '@open-northland/editor/rules';
import { type TextUse, textUses } from '@open-northland/editor/texts';
import {
  type FolderId,
  type GroupId,
  idNumber,
  type Page,
  type Rule,
  type RuleId,
  type ScriptDocument,
  TextId,
} from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import { bareId, scopeName, splitQualified, unknownQualifier } from '../session/index.js';
import type { PlaceCheck } from '../spots/index.js';
import type { ScopeLattice } from '../terrain/index.js';
import {
  mapLanguages,
  type NamedThing,
  nearestThings,
  nearestWords,
  oneLine,
  readText,
} from '../words/index.js';
import type { ParsedOp } from './envelope.js';
import type { EntityType, RefTarget } from './handler.js';
import { type JsonPath, type Problem, problem } from './problems.js';
import type { UnitPlacing } from './units/ground.js';

/** The checks the editor runs on the page, by id, and a run of them on a map. */
export interface PageChecker {
  readonly ids: ReadonlySet<string>;
  run(map: MapContent): readonly Finding[];
}

/** A `$name` of the batch: the entity a create gives it, and the target it stands for in a field; a
 *  unit's names no field takes, and tells the answer the unit's new id. */
export interface BatchName {
  readonly name: string;
  readonly type: EntityType;
  readonly target?: RefTarget;
  readonly id: string;
  /** The index of the create that gives it. */
  readonly op: number;
  /** A new place's or group's kind, which a field of a kind checks. */
  readonly kind?: string;
}

/** A thing a field may name, with its kind where the field asks for one: a place's or a group's. */
export interface Thing extends NamedThing {
  readonly kind?: string;
}

export interface StoredRule {
  readonly rule: Rule;
  readonly folder: FolderId;
}

/** The scope a batch is validated against. */
export interface BatchInput {
  readonly map: MapContent;
  readonly scope: SubMapId | null;
  readonly documents: ScopeDocuments;
  readonly editor: EditorDocument;
  readonly meta: EditableMeta;
  readonly ports: Pick<AgentPorts, 'words' | 'content'>;
  /** What notes on written places read; null while the host gives no placement ground. */
  readonly placing: PlaceCheck | null;
  /** What units stand on, read where an op writes a unit. */
  readonly units?: UnitPlacing;
  /** The map's findings, read where an op marks a check's warnings intended. */
  readonly findings?: readonly Finding[];
  /** The editor's own checks, which a mark runs on the map as the batch leaves it. */
  readonly checker?: PageChecker;
  /** The scope's continents, read where an op writes a plan. */
  readonly lattice?: ScopeLattice;
}

export type Resolved =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly problem: Problem };

/** What every op of a batch validates against: the scope as stored and what the batch makes of it. */
export interface Batch extends BatchInput {
  /** The batch's ops by index, null where the envelope was refused. */
  readonly ops: readonly (ParsedOp | null)[];
  /** The id each create was allocated, by op index. */
  readonly created: ReadonlyMap<number, string>;
  /** The bare id of the entity each op writes, by op index: a create's new id, the stored entity a
   *  qualified or bare id names, or the new one a `$name` names. */
  readonly targets: ReadonlyMap<number, string>;
  /** The ids past the first a create of several alike units makes, by op index. */
  readonly moreIds: ReadonlyMap<number, readonly string[]>;
  readonly batchNames: ReadonlyMap<string, BatchName>;
  /** Stored entities the batch deletes, and stored rules it moves. */
  readonly deleted: ReadonlySet<string>;
  readonly moved: ReadonlySet<string>;
  /** Each rule a create, replace or patch writes, as it will be stored; filled as the ops validate. */
  readonly written: Map<RuleId, Rule>;
  /** The folder each rule the batch creates goes to. */
  readonly placed: Map<RuleId, FolderId>;
  /** Each briefing page a create or replace writes whole, as it will be stored. */
  readonly pages: Map<string, Page>;
  /** Each rule a move places, with its op's index and the folder it goes to, read once every op
   *  validated: a move next to a rule goes to that rule's folder. */
  readonly moves: Map<RuleId, { readonly op: number; readonly folder: () => FolderId | undefined }>;
  /** Checks that read every op, run once every op validated. */
  readonly deferred: (() => readonly Problem[])[];
  /** The script as the batch's line ops leave it, op by op, which a later line op's index reads. */
  readonly lineDraft: { script: ScriptDocument };
  /** The script's own groups, which tell the lines that continue an action row. */
  own(): ReadonlySet<GroupId>;
  /** What names what in the stored script. */
  index(): ScriptIndex;
  /** Where the stored script and briefing name each text. */
  textUses(): ReadonlyMap<TextId, readonly TextUse[]>;
  /** The languages the map is written in, its main language first. */
  languages(): readonly Language[];
  /** A text id no stored text, create of the batch or earlier call holds; null once they ran out. */
  newTextId(): TextId | null;
  storedRule(id: string): StoredRule | undefined;
  /** The things of `target` the scope holds once the batch is applied, by id. */
  things(target: RefTarget): ReadonlyMap<string, Thing>;
  /** The bare id `written` stands for in a field taking `target`: an id of the scope, or a $name. */
  resolve(written: string, target: RefTarget, path: JsonPath): Resolved;
  /** Why `id` is not a thing of `target`, of `kind` (or one of `kind`) where given, once the batch is
   *  applied; null when it is. */
  missing(id: string, target: RefTarget, path: JsonPath, kind?: string | readonly string[]): Problem | null;
}

/** How a refusal names the things of each target. */
const TARGET_NOUNS: Readonly<Record<RefTarget, readonly [string, string]>> = {
  place: ['place', 'places'],
  people: ['people group', 'people groups'],
  vehicles: ['vehicles group', 'vehicles groups'],
  buildings: ['buildings group', 'buildings groups'],
  animals: ['animals group', 'animals groups'],
  group: ['group', 'groups'],
  rule: ['rule', 'rules'],
  text: ['text', 'texts'],
  page: ['briefing page', 'briefing pages'],
  tribute: ['tribute', 'tributes'],
  button: ['button', 'buttons'],
  question: ['question', 'questions'],
  signal: ['signal', 'signals'],
  counter: ['counter', 'counters'],
  subMap: ['sub-map', 'sub-maps'],
  folder: ['folder', 'folders'],
};
export function targetNoun(target: RefTarget, many = false): string {
  const [one, more] = TARGET_NOUNS[target];
  return many ? more : one;
}

/** The most characters of a text a refusal quotes beside its id. An agent design value. */
const TEXT_LABEL_CHARS = 40;
/** The kinds a group is of, each also the target a field naming such a group takes. */
export const GROUP_KINDS: readonly GroupKind[] = ['people', 'vehicles', 'buildings', 'animals'];
export const isGroupKind = (kind: unknown): kind is GroupKind => GROUP_KINDS.some((each) => each === kind);

/** Whether `target` takes a group, of one kind or of the kinds its field lists. */
const takesGroup = (target: RefTarget): boolean => target === 'group' || isGroupKind(target);

/** Whether a $name of `named` may stand where `target` is taken: a group of any kind where a field of
 *  several kinds takes one, whose kind `missing` then holds to the field's. */
const fits = (named: RefTarget | undefined, target: RefTarget): boolean =>
  named !== undefined && (named === target || (target === 'group' && isGroupKind(named)));

/** The indefinite article before `word`. */
const article = (word: string): string => (/^[aeiou]/.test(word) ? 'an' : 'a');

/** `people` or `vehicles or buildings`: the kinds a field takes. */
const kindsText = (kinds: readonly string[]): string =>
  kinds.length <= 1 ? (kinds[0] ?? '') : `${kinds.slice(0, -1).join(', ')} or ${kinds.at(-1)}`;

function textLabel(text: Readonly<Record<string, string | undefined>> | undefined, map: MapContent) {
  const read = readText(text, map.meta.language);
  return read === undefined ? undefined : oneLine(read.words, TEXT_LABEL_CHARS);
}

/** The actions that cross from one scope to another: to a sub-map, and back to the map that started it. */
const TRAVEL_KINDS = ['travelToMap', 'returnToMainMap'] as const satisfies readonly ActionKind[];

/**
 * Why `written`, an id qualified by another scope than the batch's, cannot stand: a scope the map does
 * not have, or another scope's id, which an op may write only in a call on that scope (`target`) and a
 * field never names (`reference`), as each scope's script names its own ids.
 */
export function scopeProblem(
  input: Pick<BatchInput, 'map' | 'scope'>,
  written: string,
  path: JsonPath,
  use: 'target' | 'reference',
): Problem {
  const { map, scope } = input;
  const unknown = unknownQualifier(map, written);
  if (unknown !== null) return problem(path, unknown.code, unknown.message);
  const named = splitQualified(written)?.scope ?? '';
  const here = scopeName(scope);
  if (use === 'target') {
    const message = `${written} belongs to scope "${named}", and this call writes "${here}". Send its ops in a call with scope "${named}".`;
    return problem(path, 'otherScope', message);
  }
  const [to, back] = TRAVEL_KINDS;
  const message = `${written} is an id of scope "${named}"; an op names ids of its own scope ("${here}") only. Each scope's rules run on their own map: a rule reaches a sub-map only by a ${to} action, and the map that started it by ${back}.`;
  return problem(path, 'otherScope', message);
}

const storedByScript = new WeakMap<ScriptDocument, ReadonlyMap<string, StoredRule>>();

/** Every rule of `script` with its folder, by id; built once per script. */
export function storedRules(script: ScriptDocument): ReadonlyMap<string, StoredRule> {
  const known = storedByScript.get(script);
  if (known !== undefined) return known;
  const rules = new Map<string, StoredRule>();
  for (const folder of script.folders)
    for (const rule of folder.rules) rules.set(rule.id, { rule, folder: folder.id });
  storedByScript.set(script, rules);
  return rules;
}

/** Rule `id` as `script` holds it. */
export const ruleIn = (script: ScriptDocument, id: RuleId): Rule | undefined =>
  storedRules(script).get(id)?.rule;

/** The prefix of a text id, `t12`. */
export const TEXT_PREFIX = 't';
const isTextId = (id: string): boolean => TextId.safeParse(id).success;

/** `created` holds every id the batch's creates were allocated, by op index. */
export function createBatch(
  input: BatchInput,
  ops: readonly (ParsedOp | null)[],
  batchNames: ReadonlyMap<string, BatchName>,
  deleted: ReadonlySet<string>,
  moved: ReadonlySet<string>,
  created: ReadonlyMap<number, string> = new Map(),
  moreIds: ReadonlyMap<number, readonly string[]> = new Map(),
  targets: ReadonlyMap<number, string> = created,
): Batch {
  const { map, scope, documents } = input;
  const { script, texts, briefing } = documents;
  let own: ReadonlySet<GroupId> | undefined;
  let index: ScriptIndex | undefined;
  let uses: ReadonlyMap<TextId, readonly TextUse[]> | undefined;
  let languages: readonly Language[] | undefined;
  /** The largest text number of the scope and the batch so far, read on the first new text id. */
  let largestText: number | undefined;
  const lists = new Map<RefTarget, ReadonlyMap<string, Thing>>();

  const createdThings = (target: RefTarget): Thing[] =>
    [...batchNames.values()]
      .filter((entry) => fits(entry.target, target))
      .map((entry) => {
        const op = ops[entry.op];
        const label = op?.op === 'create' ? op.value?.label : undefined;
        return {
          id: entry.id,
          ...(typeof label === 'string' ? { label } : {}),
          ...(entry.kind === undefined ? {} : { kind: entry.kind }),
        };
      });

  const stored = (target: RefTarget): readonly Thing[] => {
    switch (target) {
      case 'place':
        return script.places;
      case 'people':
      case 'vehicles':
      case 'buildings':
      case 'animals':
      case 'group':
        return script.groups;
      case 'rule':
        return script.folders.flatMap((folder) => folder.rules);
      case 'folder':
        return script.folders;
      case 'tribute':
        return script.tributes;
      case 'button':
        return script.buttons ?? [];
      case 'question':
        return script.questions ?? [];
      case 'signal':
        return script.signals;
      case 'counter':
        return countersInReach(script, map.main.script);
      case 'page':
        return briefing.pages;
      case 'text':
        return Object.entries(texts.texts).map(([id, text]) => ({ id, label: textLabel(text, map) }));
      case 'subMap':
        return map.meta.subMaps.map(({ id, title }) => ({ id, label: textLabel(title, map) }));
    }
  };

  const things = (target: RefTarget): ReadonlyMap<string, Thing> => {
    const known = lists.get(target);
    if (known !== undefined) return known;
    const kept = stored(target).filter((thing) => !deleted.has(thing.id));
    const list = new Map([...kept, ...createdThings(target)].map((thing) => [thing.id, thing]));
    lists.set(target, list);
    return list;
  };

  const resolve = (written: string, target: RefTarget, path: JsonPath): Resolved => {
    if (written.startsWith('$')) {
      const entry = batchNames.get(written);
      if (entry === undefined) {
        const names = [...batchNames.keys()];
        const hint =
          names.length === 0
            ? 'The batch names nothing.'
            : `Names: ${nearestWords(written, names).join(', ')}.`;
        return {
          ok: false,
          problem: problem(
            path,
            'unknownName',
            `got "${written}". No create of this batch gives it. ${hint}`,
          ),
        };
      }
      if (!fits(entry.target, target)) {
        const message = `"${written}" names the new ${entry.type} ${entry.id}; this takes a ${targetNoun(target)}.`;
        return { ok: false, problem: problem(path, 'wrongKind', message) };
      }
      return { ok: true, id: entry.id };
    }
    if (target === 'subMap') return { ok: true, id: written };
    const bare = bareId(scope, written);
    return bare.ok ? bare : { ok: false, problem: scopeProblem(input, written, path, 'reference') };
  };

  const missing = (
    id: string,
    target: RefTarget,
    path: JsonPath,
    kind?: string | readonly string[],
  ): Problem | null => {
    const list = things(target);
    const found = list.get(id);
    const kinds = kind === undefined ? undefined : typeof kind === 'string' ? [kind] : kind;
    const takes = ({ kind: held }: Thing): boolean =>
      kinds === undefined || held === undefined || kinds.includes(held);
    if (found !== undefined && takes(found)) return null;
    if (found !== undefined) {
      const noun = takesGroup(target) ? 'group' : targetNoun(target);
      const taken = kindsText(kinds ?? []);
      const message = `got "${id}", ${article(found.kind ?? '')} ${found.kind} ${noun}; this takes ${article(taken)} ${taken} ${noun}.`;
      return problem(path, 'wrongKind', message);
    }
    const fitting = [...list.values()].filter(takes);
    const gone = deleted.has(id) ? ', which this batch deletes' : '';
    const nouns = targetNoun(target, true);
    const hint =
      fitting.length === 0
        ? `The scope has no ${nouns}.`
        : `Nearest ${nouns}: ${nearestThings(id, fitting).join(', ')}.`;
    return problem(path, 'unknownId', `got "${id}"${gone}. ${hint}`);
  };

  return {
    ...input,
    ops,
    created,
    moreIds,
    targets,
    batchNames,
    deleted,
    moved,
    written: new Map(),
    placed: new Map(),
    pages: new Map(),
    moves: new Map(),
    deferred: [],
    lineDraft: { script },
    own: () => {
      own ??= ownGroups(script);
      return own;
    },
    index: () => {
      index ??= scriptIndex(documents);
      return index;
    },
    textUses: () => {
      uses ??= textUses(documents);
      return uses;
    },
    languages: () => {
      languages ??= mapLanguages(map);
      return languages;
    },
    newTextId: () => {
      largestText ??= [...Object.keys(texts.texts), ...[...created.values()].filter(isTextId)].reduce(
        (largest, each) => Math.max(largest, idNumber(each)),
        0,
      );
      const id = freeId(TEXT_PREFIX, largestText === 0 ? [] : [`${TEXT_PREFIX}${largestText}`]);
      if (id !== null) largestText = idNumber(id);
      return id;
    },
    storedRule: (id) => storedRules(script).get(id),
    things,
    resolve,
    missing,
  };
}
