import type { MapTextLanguage } from '@open-northland/data';
import { buildProblemReport, type ConversionChange, conversionFindings } from '@open-northland/editor/check';
import { refusalText, type SeatNaming } from '../../../content/map/refusal-text.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { button, element, write } from '../../../hud/dom/parts/dom.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { openEditorDialog } from '../shell/dialog.js';
import { shownMapText } from '../shell/map-text.js';
import { mibText } from '../shell/save-view.js';
import { LOADING_DIALOG_WIDTH } from './choose-dialog.js';
import type { ConvertedNote } from './converted-note.js';

export interface ConvertedDialogDeps {
  readonly words: EditorMessages;
  readonly scale: number;
  readonly note: ConvertedNote;
  readonly tag: string;
  readonly language: MapTextLanguage;
  /** How the editor names the map's players, which a draft's reason may name. */
  readonly seats: SeatNaming;
  /** Goes to the fix of the first reason the game refuses the map for. */
  readonly showFix: () => void;
  readonly closed: () => void;
}

/** The map's name as the dialog and its toast give it. */
const nameOf = (note: ConvertedNote, language: MapTextLanguage): string =>
  shownMapText(localizedMapText(note.map.title, language) ?? '');

/** The toast that says everything carried over, for a map whose conversion left nothing to tell;
 *  null when „Mapa wczytana” has more to say. */
export function wholeConversionText(
  note: ConvertedNote,
  words: EditorMessages,
  language: MapTextLanguage,
): string | null {
  const { notes, map, lone } = note;
  if (lone || map.refused !== null || notes.lost.length > 0 || notes.changed.length > 0) return null;
  return formatMessage(words.mapFile.converted.whole, { name: nameOf(note, language) });
}

/** One sentence of what the conversion changed. */
function changeText(change: ConversionChange, words: EditorMessages, tag: string): string {
  const own = words.mapFile.converted;
  switch (change.kind) {
    case 'recordings':
      return formatMessage(own.recordings, { count: change.count, size: mibText(change.bytes, tag) });
    case 'roads':
      return own.roads;
    case 'neverHolds':
      return formatMessage(own.neverHolds, { count: change.count });
  }
}

/**
 * „Mapa wczytana” over the editor once a map converted from the original format first opens (UI.md
 * "Loading an original-format map", step 3): that it is a copy in the new format, for a lone `map.dat`
 * that the terrain alone came in, for a draft the game's first reason with the way to its fix, then
 * „Nie przeniesiono”, the rows of the problem model the conversion's losses make, and „Zmieniono przy
 * konwersji”, each one plain sentence with its count.
 */
export function openConvertedDialog(deps: ConvertedDialogDeps): void {
  const { words, note } = deps;
  const own = words.mapFile.converted;
  const dialog = openEditorDialog({
    title: own.title,
    subtitle: nameOf(note, deps.language),
    width: LOADING_DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: deps.closed,
  });
  const paragraph = (text: string, className = 'editor-note'): HTMLElement => {
    const node = element('p', className);
    write(node, text);
    return node;
  };
  const section = (title: string, lines: readonly string[]): HTMLElement[] => {
    if (lines.length === 0) return [];
    const heading = element('h3', 'editor-mapfile__heading');
    write(heading, title);
    const list = element('ul', 'editor-mapfile__lines');
    for (const text of lines) {
      const item = element('li', '');
      write(item, text);
      list.append(item);
    }
    return [heading, list];
  };
  const parts: HTMLElement[] = [];
  const { refused } = note.map;
  if (refused !== null)
    parts.push(
      paragraph(
        formatMessage(own.draft, { reason: refusalText(refused, deps.seats) }),
        'editor-note editor-mapfile__draft',
      ),
    );
  parts.push(paragraph(own.intro));
  if (note.lone) parts.push(paragraph(own.terrainOnly));
  const lost = buildProblemReport(conversionFindings(note.notes), []).map((row) =>
    editorText(words, row.message, deps.tag),
  );
  parts.push(
    ...section(own.lost, lost),
    ...section(
      own.changed,
      note.notes.changed.map((change) => changeText(change, words, deps.tag)),
    ),
  );
  const foot = element('div', 'editor-dialog__foot');
  if (refused !== null) {
    const fix = button('on-button');
    write(fix, own.showFix);
    fix.addEventListener('click', () => {
      dialog.close();
      deps.showFix();
    });
    foot.append(fix);
  }
  const ok = button('on-button on-button--primary');
  write(ok, own.ok);
  ok.addEventListener('click', () => dialog.close());
  foot.append(ok);
  dialog.body.append(...parts, foot);
  ok.focus();
}
