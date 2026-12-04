import type { SubMapId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { mapLanguages } from '../words/index.js';
import { qualifiedId, scopeName } from './scope.js';
import type { CallStart, EditKind, PlayerEdit } from './session.js';

/** The most player edits a header names; the rest are counted. An agent design value. */
export const MAX_NAMED_EDITS = 20;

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

/** `the player undid your step "Add the quest"`: the layer's steps the player undid, newest first. */
function undoneText(notes: readonly string[]): string {
  const quoted = notes.map((note) => JSON.stringify(note)).join(', ');
  return `the player undid your ${notes.length === 1 ? 'step' : 'steps'} ${quoted}`;
}

const titlePart = ({ meta }: MapModel): string =>
  `map ${JSON.stringify(meta.title[meta.language] ?? meta.header.map)}`;

/** `map "Title" | rev 41`: the header of an answer given before a scope is known. */
export const briefHeader = (model: MapModel, rev: number): string => `${titlePart(model)} | rev ${rev}`;

/** `map texts in pol` on a map written in several languages: the language every map text an answer
 *  quotes is in, unless a row names another. */
function textsPart(model: MapModel): string | null {
  return mapLanguages(model).length > 1 ? `map texts in ${model.meta.language}` : null;
}

/** The first line of a response: `map "Title" | scope main | rev 41 | map texts in pol | the player
 *  undid your step "Add the quest" | 2 player edits since your last call: r12, p3`. */
export function headerLine(model: MapModel, scope: SubMapId | null, start: CallStart): string {
  const parts = [titlePart(model), `scope ${scopeName(scope)}`, `rev ${start.rev}`];
  const texts = textsPart(model);
  if (texts !== null) parts.push(texts);
  if (start.mapChanged) parts.push('map_changed: another map is open, ids from earlier calls are void');
  if (start.undone.length > 0) parts.push(undoneText(start.undone));
  if (start.playerEdits.length > 0) parts.push(editsText(model, scope, start.playerEdits));
  return parts.join(' | ');
}
