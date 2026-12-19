import type { SubMapId } from '@open-northland/data';
import type { MapContent, ScopeDocuments } from '@open-northland/editor/model';
import { countersInReach } from '@open-northland/editor/rules';
import { type ScriptDocument, untaggedKind } from '@open-northland/map-format';
import { refusalLine } from '../call/index.js';
import { bareId, type IdAnswer, unknownQualifier } from '../session/index.js';
import { nearestIds } from '../words/index.js';

/** What an id of a scope names, after the document shape that holds it; a file is the map's, read
 *  from every scope. */
export type ThingKind =
  | 'folder'
  | 'rule'
  | 'point'
  | 'area'
  | 'square'
  | 'route'
  | 'group'
  | 'unit'
  | 'signal'
  | 'tribute'
  | 'counter'
  | 'button'
  | 'question'
  | 'text'
  | 'page'
  | 'file';

/** The call that reads an id of each kind, which a refusal of an id of a kind a tool does not take
 *  names. */
const READ_BY: { readonly [Kind in ThingKind]: string } = {
  folder: 'read_script folder',
  rule: 'read_script ids',
  point: 'find_things ids',
  area: 'find_things ids',
  square: 'find_things ids',
  route: 'find_things ids',
  group: 'find_things ids',
  unit: 'find_things ids',
  signal: 'find_things ids',
  tribute: 'find_things ids',
  counter: 'find_things ids',
  button: 'find_things ids',
  question: 'find_things ids',
  text: 'find_things ids',
  page: 'find_things ids',
  file: 'find_things ids',
};

/** How many kinds a refusal of an id of another kind names; past it, it says the call does not take
 *  the id. An agent design value. */
const MAX_KINDS_NAMED = 3;

/** Every id of a scope's documents and what it names, the counters main script `main` shares among them. */
export function scopeIds(
  { script, texts, briefing }: ScopeDocuments,
  main: ScriptDocument,
): ReadonlyMap<string, ThingKind> {
  const ids = new Map<string, ThingKind>();
  for (const folder of script.folders) {
    ids.set(folder.id, 'folder');
    for (const rule of folder.rules) ids.set(rule.id, 'rule');
  }
  for (const place of script.places) ids.set(place.id, place.kind);
  for (const group of script.groups) ids.set(group.id, 'group');
  for (const unit of script.units) ids.set(unit.id, 'unit');
  for (const signal of script.signals) ids.set(signal.id, 'signal');
  for (const tribute of script.tributes) ids.set(tribute.id, 'tribute');
  for (const counter of countersInReach(script, main)) ids.set(counter.id, 'counter');
  for (const button of script.buttons ?? []) ids.set(button.id, 'button');
  for (const question of script.questions ?? []) ids.set(question.id, 'question');
  for (const id of Object.keys(texts.texts)) ids.set(id, 'text');
  for (const page of briefing.pages) ids.set(page.id, 'page');
  return ids;
}

/**
 * The bare id `written` names in `scope`: given bare, or qualified by `scope`. A qualifier the map has
 * no scope for is refused as the write path refuses it; one of another scope asks for that scope.
 */
export function scopedId(map: MapContent, scope: SubMapId | null, written: string): IdAnswer {
  const unknown = unknownQualifier(map, written);
  return unknown === null ? bareId(scope, written) : { ok: false, refusal: unknown };
}

export type IdsAnswer =
  | { readonly ok: true; readonly ids: readonly string[] }
  | { readonly ok: false; readonly refusals: readonly string[] };

/** What ids are read against: the map, the call's scope, the scope's ids and how an answer prints one. */
export interface IdContext {
  readonly map: MapContent;
  readonly scope: SubMapId | null;
  readonly ids: ReadonlyMap<string, ThingKind>;
  qualified(id: string): string;
}

/**
 * The bare ids `written` name in the context's scope, each of `kinds` where given; every id that is not
 * refused at once: an id of another kind with the call that reads it, an unknown one with the nearest
 * ids that are. A refusal's message starts with argument `path` where given.
 */
export function knownIds(
  written: readonly string[],
  context: IdContext,
  kinds?: ReadonlySet<ThingKind>,
  path?: string,
): IdsAnswer {
  const { ids, qualified } = context;
  const found: string[] = [];
  const refusals: string[] = [];
  const refusal = (code: string, message: string) =>
    refusalLine(code, path === undefined ? message : `${path}: ${message}`);
  const candidates = [...ids].flatMap(([id, kind]) => (kinds === undefined || kinds.has(kind) ? [id] : []));
  const named = kinds !== undefined && kinds.size <= MAX_KINDS_NAMED ? [...kinds].join(' or ') : null;
  const what = named === null ? 'no id' : `no ${named} id`;
  const taken = named === null ? 'which this does not take' : `not a ${named}`;
  for (const each of written) {
    const bare = scopedId(context.map, context.scope, each);
    if (!bare.ok) {
      refusals.push(refusal(bare.refusal.code, bare.refusal.message));
      continue;
    }
    const kind = ids.get(bare.id);
    if (kind !== undefined && (kinds === undefined || kinds.has(kind))) {
      found.push(bare.id);
      continue;
    }
    if (kind !== undefined) {
      const message = `"${each}" is a ${kind}, ${taken}; ${READ_BY[kind]} reads it.`;
      refusals.push(refusal('otherKind', message));
      continue;
    }
    const untagged = untaggedKind(bare.id);
    if (untagged !== undefined) {
      const message = `"${each}" names no stored thing but the ${untagged} never given a group; read_script where {"<group field>": "${each}"} lists the lines naming it.`;
      refusals.push(refusal('unknownId', message));
      continue;
    }
    const near = nearestIds(bare.id, candidates).map(qualified).join(', ');
    const message = `"${each}" is ${what} of this scope.${near === '' ? '' : ` Nearest: ${near}.`}`;
    refusals.push(refusal('unknownId', message));
  }
  return refusals.length === 0 ? { ok: true, ids: found } : { ok: false, refusals };
}
