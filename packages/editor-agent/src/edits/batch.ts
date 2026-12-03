import { type SubMapId, textReadingOrder } from '@open-northland/data';
import type { EditorDocument, MapContent, ScopeDocuments } from '@open-northland/editor/model';
import { ownGroups, type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';
import {
  clipText,
  type FolderId,
  type Group,
  type GroupId,
  type Rule,
  type RuleId,
  type ScriptDocument,
  slotTakesGroup,
} from '@open-northland/map-format';
import type { AgentPorts } from '../ports/index.js';
import { bareId } from '../session/index.js';
import type { ParsedOp } from './envelope.js';
import type { EntityType, RefTarget } from './handler.js';
import { type NamedThing, nearestThings, nearestWords } from './nearest.js';
import { type JsonPath, type Problem, problem } from './problems.js';

/** A `$name` of the batch: the entity a create gives it. */
export interface BatchName {
  readonly name: string;
  readonly type: EntityType;
  readonly target: RefTarget;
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
  readonly ports: Pick<AgentPorts, 'words' | 'content'>;
}

export type Resolved =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly problem: Problem };

/** What every op of a batch validates against: the scope as stored and what the batch makes of it. */
export interface Batch extends BatchInput {
  /** The batch's ops by index, null where the envelope was refused. */
  readonly ops: readonly (ParsedOp | null)[];
  readonly batchNames: ReadonlyMap<string, BatchName>;
  /** Stored entities the batch deletes, and stored rules it moves. */
  readonly deleted: ReadonlySet<string>;
  readonly moved: ReadonlySet<string>;
  /** Each rule a create, replace or patch writes, as it will be stored; filled as the ops validate. */
  readonly written: Map<RuleId, Rule>;
  /** The folder each rule the batch creates goes to. */
  readonly placed: Map<RuleId, FolderId>;
  /** Checks that read every op, run once every op validated. */
  readonly deferred: (() => readonly Problem[])[];
  /** The script's own groups, which tell the lines that continue an action row. */
  own(): ReadonlySet<GroupId>;
  /** What names what in the stored script. */
  index(): ScriptIndex;
  storedRule(id: string): StoredRule | undefined;
  /** The things of `target` the scope holds once the batch is applied, by id. */
  things(target: RefTarget): ReadonlyMap<string, Thing>;
  /** The bare id `written` stands for in a field taking `target`: an id of the scope, or a $name. */
  resolve(written: string, target: RefTarget, path: JsonPath): Resolved;
  /** Why `id` is not a thing of `target`, of `kind` where given, once the batch is applied; null when it is. */
  missing(id: string, target: RefTarget, path: JsonPath, kind?: string): Problem | null;
}

/** How a refusal names the things of each target. */
const TARGET_NOUNS: Readonly<Record<RefTarget, readonly [string, string]>> = {
  place: ['place', 'places'],
  people: ['people group', 'people groups'],
  vehicles: ['vehicles group', 'vehicles groups'],
  buildings: ['buildings group', 'buildings groups'],
  animals: ['animals group', 'animals groups'],
  rule: ['rule', 'rules'],
  text: ['text', 'texts'],
  page: ['briefing page', 'briefing pages'],
  tribute: ['tribute', 'tributes'],
  signal: ['signal', 'signals'],
  subMap: ['sub-map', 'sub-maps'],
  folder: ['folder', 'folders'],
};
export function targetNoun(target: RefTarget, many = false): string {
  const [one, more] = TARGET_NOUNS[target];
  return many ? more : one;
}

/** The most characters of a text a refusal quotes beside its id. An agent design value. */
const TEXT_LABEL_CHARS = 40;
const GROUP_TARGETS: ReadonlySet<RefTarget> = new Set(['people', 'vehicles', 'buildings', 'animals']);

const isGroupTarget = (target: RefTarget): target is Group['kind'] => GROUP_TARGETS.has(target);

/** Whether a $name of `named` may stand where `target` is taken. */
const fits = (named: RefTarget, target: RefTarget): boolean =>
  named === target || (isGroupTarget(named) && isGroupTarget(target) && slotTakesGroup(target, named));

function textLabel(text: Readonly<Record<string, string | undefined>> | undefined, map: MapContent) {
  if (text === undefined) return undefined;
  for (const code of textReadingOrder(map.meta.language)) {
    const written = text[code];
    if (written !== undefined) return clipText(written.replace(/\s+/g, ' ').trim(), TEXT_LABEL_CHARS);
  }
  return undefined;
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

export function createBatch(
  input: BatchInput,
  ops: readonly (ParsedOp | null)[],
  batchNames: ReadonlyMap<string, BatchName>,
  deleted: ReadonlySet<string>,
  moved: ReadonlySet<string>,
): Batch {
  const { map, scope, documents } = input;
  const { script, texts, briefing } = documents;
  let own: ReadonlySet<GroupId> | undefined;
  let index: ScriptIndex | undefined;
  const lists = new Map<RefTarget, ReadonlyMap<string, Thing>>();

  const created = (target: RefTarget): Thing[] =>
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
        return script.groups;
      case 'rule':
        return script.folders.flatMap((folder) => folder.rules);
      case 'folder':
        return script.folders;
      case 'tribute':
        return script.tributes;
      case 'signal':
        return script.signals;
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
    const list = new Map([...kept, ...created(target)].map((thing) => [thing.id, thing]));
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
    return bare.ok ? bare : { ok: false, problem: problem(path, 'otherScope', bare.refusal.message) };
  };

  const missing = (id: string, target: RefTarget, path: JsonPath, kind?: string): Problem | null => {
    const list = things(target);
    const found = list.get(id);
    const takes = ({ kind: held }: Thing): boolean => {
      if (kind === undefined || held === undefined) return true;
      return isGroupTarget(target) && isGroupKind(held) ? slotTakesGroup(target, held) : held === kind;
    };
    if (found !== undefined && takes(found)) return null;
    if (found !== undefined) {
      const noun = isGroupTarget(target) ? 'group' : targetNoun(target);
      const message = `got "${id}", a ${found.kind} ${noun}; this takes a ${kind} ${noun}.`;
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
    batchNames,
    deleted,
    moved,
    written: new Map(),
    placed: new Map(),
    deferred: [],
    own: () => {
      own ??= ownGroups(script);
      return own;
    },
    index: () => {
      index ??= scriptIndex(documents);
      return index;
    },
    storedRule: (id) => storedRules(script).get(id),
    things,
    resolve,
    missing,
  };
}

const GROUP_KINDS: ReadonlySet<string> = GROUP_TARGETS;
const isGroupKind = (kind: string): kind is Group['kind'] => GROUP_KINDS.has(kind);
