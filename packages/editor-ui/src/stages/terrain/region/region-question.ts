import type { MapModel } from '@open-northland/editor/model';
import type { RegionEdit } from '@open-northland/editor/terrain';
import { formatMessage } from '@open-northland/i18n';
import type { ScriptDocument } from '@open-northland/map-format';
import { element, write } from '@open-northland/ui/parts/dom';
import { openEditorDialog } from '../../../controls/dialog.js';
import { noteLine } from '../../../controls/note.js';
import type { EditorMessages } from '../../../i18n/index.js';
import { seatColourName } from '../../../shell/seat-ink.js';

/** The question's width in design px. An editor design value. */
const DIALOG_WIDTH = 460;

type Unit = ScriptDocument['units'][number];
const UNIT_KINDS = [
  'building',
  'person',
  'animal',
  'vehicle',
  'signpost',
] as const satisfies readonly Unit['kind'][];

/** Which edit the question asks about, by the word its button carries. */
export type RegionAction = 'paste' | 'move' | 'cut';

/** The lines of what `edit` takes off the map, one per kind with its count, the starts by name. */
export function lostLines(words: EditorMessages['terrain']['region'], edit: RegionEdit): string[] {
  const { lost } = edit;
  const question = words.question;
  const kinds = UNIT_KINDS.flatMap((kind) => {
    // A monster is counted among the people.
    const count = lost.units.filter(
      (unit) => (unit.kind === 'monster' ? 'person' : unit.kind) === kind,
    ).length;
    return count === 0 ? [] : [formatMessage(question.count, { what: question.kinds[kind], count })];
  });
  const count = (what: string, amount: number) =>
    amount === 0 ? [] : [formatMessage(question.count, { what, count: amount })];
  const starts = lost.starts.map(({ seat, next }) => {
    const entry = edit.base.seats.find((candidate) => candidate.seat === seat);
    const name = entry === undefined ? '' : seatColourName(entry.color);
    return formatMessage(next === null ? question.startGone : question.startMoves, { seat, name });
  });
  return [...starts, ...kinds, ...count(question.links, lost.links), ...count(question.groups, lost.groups)];
}

/**
 * Asks before `edit` takes units off the map, since a destructive step asks first and names what is
 * lost with counts: the starts that go or move, the units by kind, the links that name them and the
 * groups left empty, and that an undo brings them back. „Anuluj” starts with the
 * keyboard; the primary button carries the edit's own word.
 */
export function askBeforeRegionEdit(deps: {
  readonly words: EditorMessages['terrain']['region'];
  readonly edit: RegionEdit;
  readonly action: RegionAction;
  readonly model: MapModel;
  readonly scale: number;
  readonly confirmed: () => void;
  readonly closed: () => void;
}): void {
  const { words, action } = deps;
  const lead = noteLine(words.question.lost);
  const lines = element('ul', 'editor-region__lost');
  for (const text of lostLines(words, deps.edit)) {
    const line = element('li', '');
    write(line, text);
    lines.append(line);
  }
  const note = noteLine(words.question.undo);
  const dialog = openEditorDialog({
    title: words.question[action],
    width: DIALOG_WIDTH,
    scale: deps.scale,
    about: deps.model,
    closed: deps.closed,
    actions: {
      cancel: words.question.cancel,
      primary: { label: words[action], run: deps.confirmed },
      startOn: 'cancel',
      danger: true,
    },
  });
  dialog.body.append(lead, lines, note);
}
