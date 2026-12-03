import type { SubMapId } from '@open-northland/data';
import { type MapModel, type ScopeDocuments, scopeOf } from '@open-northland/editor/model';
import { qualifiedId, scopeName } from './scope.js';

/** The most player edits a header names; the rest are counted. An agent design value. */
export const MAX_NAMED_EDITS = 20;

export type EditKind = 'changed' | 'added' | 'deleted';

/** A rule or thing of a scope that changed since the layer's last call on it. */
export interface PlayerEdit {
  readonly id: string;
  readonly kind: EditKind;
}

/** What a call learns as it starts. */
export interface CallStart {
  /** Another map is open than at the layer's last call. */
  readonly mapChanged: boolean;
  /** Empty on the first call on a scope. */
  readonly playerEdits: readonly PlayerEdit[];
}

/**
 * What the layer remembers between calls of one host: the open map and, per scope, every rule and
 * thing as it last saw or wrote it. Documents replace only the objects an edit changes, so a
 * different object under an id is an edit.
 */
export interface AgentSession {
  /** Starts a call on `scope` of `model`: the player's edits since the last call on it. */
  begin(model: MapModel, scope: SubMapId | null): CallStart;
  /** Takes the layer's own edit of `scope`, made from `before`, as seen; edits of others since
   *  `begin` stay to be reported. */
  wrote(model: MapModel, scope: SubMapId | null, before: ScopeDocuments): void;
}

type Things = Map<string, object>;

/** The rules, places, groups, signals, tributes and texts of a scope by id, in that order. */
function thingsOf({ script, texts }: ScopeDocuments): Things {
  const things: Things = new Map();
  for (const folder of script.folders) for (const rule of folder.rules) things.set(rule.id, rule);
  for (const list of [script.places, script.groups, script.signals, script.tributes]) {
    for (const thing of list) things.set(thing.id, thing);
  }
  for (const [id, text] of Object.entries(texts.texts)) things.set(id, text);
  return things;
}

function editsBetween(before: ReadonlyMap<string, object>, after: ReadonlyMap<string, object>): PlayerEdit[] {
  const edits: PlayerEdit[] = [];
  for (const [id, thing] of after) {
    const was = before.get(id);
    if (was === undefined) edits.push({ id, kind: 'added' });
    else if (was !== thing) edits.push({ id, kind: 'changed' });
  }
  for (const id of before.keys()) if (!after.has(id)) edits.push({ id, kind: 'deleted' });
  return edits;
}

export function createAgentSession(): AgentSession {
  let open: { readonly model: MapModel; readonly map: string } | null = null;
  const seen = new Map<SubMapId | null, Things>();
  return {
    begin(model, scope) {
      const map = model.meta.header.map;
      const mapChanged = open !== null && (open.model !== model || open.map !== map);
      if (open === null || mapChanged) {
        seen.clear();
        open = { model, map };
      }
      const now = thingsOf(scopeOf(model, scope));
      const before = seen.get(scope);
      seen.set(scope, now);
      return { mapChanged, playerEdits: before === undefined ? [] : editsBetween(before, now) };
    },
    wrote(model, scope, before) {
      const held = seen.get(scope);
      if (held === undefined || open?.model !== model) return;
      const after = thingsOf(scopeOf(model, scope));
      for (const { id, kind } of editsBetween(thingsOf(before), after)) {
        const thing = after.get(id);
        if (kind === 'deleted' || thing === undefined) held.delete(id);
        else held.set(id, thing);
      }
    },
  };
}

const EDIT_MARKS: Readonly<Record<EditKind, string>> = {
  changed: '',
  added: ' (new)',
  deleted: ' (deleted)',
};

function editsText(model: MapModel, scope: SubMapId | null, edits: readonly PlayerEdit[]): string {
  const named = edits
    .slice(0, MAX_NAMED_EDITS)
    .map(({ id, kind }) => `${qualifiedId(model, scope, id)}${EDIT_MARKS[kind]}`);
  const rest = edits.length - named.length;
  const noun = edits.length === 1 ? 'player edit' : 'player edits';
  return `${edits.length} ${noun} since your last call: ${named.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
}

/** The first line of a response: `map "Title" | scope main | rev 41 | 2 player edits since your last
 *  call: r12, p3`. `rev` counts every change of the map, so it is read as the response is written. */
export function headerLine(model: MapModel, scope: SubMapId | null, start: CallStart): string {
  const { meta } = model;
  const title = meta.title[meta.language] ?? meta.header.map;
  const parts = [`map ${JSON.stringify(title)}`, `scope ${scopeName(scope)}`, `rev ${model.generation}`];
  if (start.mapChanged) parts.push('map_changed: another map is open, ids from earlier calls are void');
  if (start.playerEdits.length > 0) parts.push(editsText(model, scope, start.playerEdits));
  return parts.join(' | ');
}
