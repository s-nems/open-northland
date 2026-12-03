import type { SubMapId } from '@open-northland/data';
import type { ScopeDocuments } from '@open-northland/editor/model';
import { refusalLine } from '../call/index.js';
import { bareId } from '../session/index.js';

/** What an id of a scope names, after the document shape that holds it. */
export type ThingKind =
  | 'folder'
  | 'rule'
  | 'point'
  | 'area'
  | 'square'
  | 'group'
  | 'unit'
  | 'signal'
  | 'tribute'
  | 'text'
  | 'page';

/** Every id of a scope's documents and what it names. */
export function scopeIds({ script, texts, briefing }: ScopeDocuments): ReadonlyMap<string, ThingKind> {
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
  for (const id of Object.keys(texts.texts)) ids.set(id, 'text');
  for (const page of briefing.pages) ids.set(page.id, 'page');
  return ids;
}

/** How many near ids a refusal offers. An agent design value. */
export const NEAREST_IDS = 3;
const ID_PARTS = /^([a-z]+)(\d+)$/;

function sharedPrefix(a: string, b: string): number {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at++;
  return at;
}

/** The ids of `known` nearest `written`: of its letters by the closest number, else by the longest
 *  shared start. */
export function nearestIds(written: string, known: Iterable<string>, count = NEAREST_IDS): readonly string[] {
  const parts = ID_PARTS.exec(written);
  const scored = [...known].map((id) => {
    const other = ID_PARTS.exec(id);
    if (parts?.[1] !== undefined && other?.[1] === parts[1])
      return { id, sameKind: true, score: Math.abs(Number(other[2]) - Number(parts[2])) };
    return { id, sameKind: false, score: -sharedPrefix(written, id) };
  });
  scored.sort((a, b) => Number(b.sameKind) - Number(a.sameKind) || a.score - b.score);
  return scored.slice(0, count).map(({ id }) => id);
}

export type IdsAnswer =
  | { readonly ok: true; readonly ids: readonly string[] }
  | { readonly ok: false; readonly refusals: readonly string[] };

/**
 * The bare ids `written` name in `scope`, each of `kinds` where given; every id that is not refused at
 * once, each with the nearest ids that are.
 */
export function knownIds(
  written: readonly string[],
  scope: SubMapId | null,
  ids: ReadonlyMap<string, ThingKind>,
  qualified: (id: string) => string,
  kinds?: ReadonlySet<ThingKind>,
): IdsAnswer {
  const found: string[] = [];
  const refusals: string[] = [];
  const candidates = [...ids].flatMap(([id, kind]) => (kinds === undefined || kinds.has(kind) ? [id] : []));
  for (const each of written) {
    const bare = bareId(scope, each);
    if (!bare.ok) {
      refusals.push(refusalLine(bare.refusal.code, bare.refusal.message));
      continue;
    }
    const kind = ids.get(bare.id);
    if (kind !== undefined && (kinds === undefined || kinds.has(kind))) {
      found.push(bare.id);
      continue;
    }
    const near = nearestIds(bare.id, candidates).map(qualified).join(', ');
    const what = kinds === undefined ? 'no id' : `no ${[...kinds].join(' or ')} id`;
    const message = `"${each}" is ${what} of this scope.${near === '' ? '' : ` Nearest: ${near}.`}`;
    refusals.push(refusalLine('unknownId', message));
  }
  return refusals.length === 0 ? { ok: true, ids: found } : { ok: false, refusals };
}
