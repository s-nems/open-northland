import type { Language } from '@open-northland/data';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { ActiveRow } from './sheet.js';
import type { SheetView } from './sheet-rows.js';
import type { ColourChoice, StyleChoice, ToolbarView } from './sheet-toolbar.js';

type SheetWords = EditorMessages['texts']['pages']['sheet'];

/** The style the toolbar shows for a row: how its cell holds its words, then how the book sets it. */
export function styleOf(row: ActiveRow): StyleChoice {
  if (row.mode !== 'plain') return row.mode;
  if (row.look.kind === 'speech') return 'speech';
  if (row.look.kind === 'signature') return 'signature';
  if (row.row.kind === 'text' && row.row.style === 'title')
    return row.look.kind === 'heading' && row.look.solemn ? 'solemn' : 'heading';
  return 'text';
}

/**
 * What the toolbar shows for the rows `acted` of page `view`: the first one's style, alignment and
 * ink, each off with its reason where the book sets such a row its own way, and the quiet line's words.
 */
export function toolbarView(
  words: SheetWords,
  names: Readonly<Record<Language, string>>,
  view: SheetView,
  acted: readonly ActiveRow[],
  centredLeft: boolean,
): ToolbarView {
  const { offs } = words;
  const insert = {
    picture: view.editable ? null : offs.absent,
    view: view.editable ? null : offs.absent,
    voice: !view.editable ? offs.absent : view.made ? null : offs.voiceConverted,
    move: !view.editable ? offs.absent : view.made ? offs.moveMade : null,
  };
  const off = (why: string, note: string | null = null): ToolbarView => ({
    style: { value: null, off: why },
    title: false,
    refused: {},
    align: { value: null, off: why },
    colour: { value: 'ink', off: why },
    insert,
    note,
  });
  if (!view.editable) return off(offs.absent);
  const [first] = acted;
  const texts = acted.filter((each) => each.row.kind === 'text');
  // Of several rows the first plain paragraph speaks for them: it takes every control.
  const lead = texts.find((each) => styleOf(each) === 'text') ?? texts[0];
  if (first === undefined) return off(offs.noCaret);
  if (lead === undefined || lead.row.kind !== 'text') return off(offs.object);
  const base = view.languages.base;
  if (first.side === 'beside' && base !== null)
    return off(formatMessage(offs.translation, { language: names[base] }));
  if (lead.row.at === null) return off(offs.alone);
  const { row, look } = lead;
  const style = styleOf(lead);
  const isTitle = look.kind === 'title';
  // A heading set here is the page's title while no heading stands above it.
  const above = view.rows.slice(0, view.rows.indexOf(row));
  const title =
    isTitle ||
    (row.style !== 'title' && !above.some((each) => each.kind === 'text' && each.style === 'title'));
  const fixed =
    style === 'heading' || style === 'solemn' ? offs.heading : style === 'text' ? null : offs.fixed;
  const colour: ColourChoice = row.color === 'red' ? 'red' : row.color === 'dimmed' ? 'dimmed' : 'ink';
  const note = centredLeft
    ? words.notes.centredLeft
    : row.link !== null
      ? words.notes.link
      : look.kind === 'speech' && look.speaker === null
        ? words.notes.quote
        : null;
  return {
    style: { value: style, off: null },
    title,
    refused: isTitle ? { solemn: offs.titleLook } : {},
    align: { value: row.align, off: fixed },
    colour: { value: colour, off: fixed },
    insert,
    note,
  };
}
