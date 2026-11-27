import type { SubMapId } from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import type { MapModel, StageId } from '@open-northland/editor/model';
import { seatControl } from '@open-northland/editor/players';
import { lobbySeatNumber } from '../../../content/map/refusal-text.js';
import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, write } from '../../../hud/dom/parts/dom.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../i18n/index.js';
import type { EditorReturn } from '../../../view/editor-address.js';
import { editorSeats } from '../check/sentence.js';
import type { SaveFailure } from '../save/protocol.js';
import {
  type AskingDialog,
  type DialogActions,
  type EditorDialogSpec,
  openEditorDialog,
} from '../shell/dialog.js';
import type { SaveState } from '../shell/save-state.js';
import './play.css';

/** Design px. */
const DIALOG_WIDTH = 520;
/** The most rows the refusal lists, the rest counted below them: an editor design value. */
const SHOWN_ROWS = 10;

/** A dialog of „Zagraj”: what it says and its buttons. */
type PlayDialog = Pick<EditorDialogSpec, 'title' | 'subtitle'> & { readonly actions: DialogActions };

/** What „Zagraj” does now: list why the game refuses the map, ask after the refused write, or explain
 *  the match start and save. Only the rows of Sprawdzenie that block play stop it. */
export type PlayStep = 'refuse' | 'unsaved' | 'start';

export function playStep(blocking: readonly ProblemRow[], failure: SaveFailure | null): PlayStep {
  if (blocking.length > 0) return 'refuse';
  return failure === null ? 'start' : 'unsaved';
}

export interface PlayDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** Whether the library holds the map, and why its last write was refused. */
  readonly saved: () => { readonly stored: boolean; readonly failure: SaveFailure | null };
  readonly save: Pick<SaveState, 'saveToPlay'>;
  /** The rows of Sprawdzenie that block play, once the check read the map as it stands. */
  readonly blocking: () => Promise<readonly ProblemRow[]>;
  /** A row's sentence, as Sprawdzenie says it. */
  readonly sentence: (row: ProblemRow) => string;
  /** Opens the fix of finding `finding` of `row`, as Sprawdzenie's list does. */
  readonly open: (row: ProblemRow, finding: number) => void;
  readonly openCheck: () => void;
  /** The stage open now, which the way back returns to. */
  readonly stage: () => StageId;
  /** The sub-map shown, null for the main map, which the way back returns to. */
  readonly subMap: SubMapId | null;
  /** The interface scale, for a dialog's own plane. */
  readonly scale: () => number;
  /** A field's typing goes into the map before „Zagraj” reads it. */
  readonly commitTyping: () => void;
  /** Whether the editor is held still, as from a save on the way out to the handover. */
  readonly held: () => boolean;
  /** The name a copy's first save gives it, in the reader's language. */
  readonly copyName: () => Promise<string>;
  /** Hands the page to the game's match start on the stored map, leading back by `back`. */
  readonly play: (back: EditorReturn) => void;
}

/** „Zagraj” (UI.md „Zagraj”), from the top bar, F5 or a library card. */
export interface Play {
  start(): void;
  /** Closes the dialog „Zagraj” has open, as the editor goes. */
  dispose(): void;
}

function paragraph(text: string, className = 'editor-note'): HTMLElement {
  const line = element('p', className);
  write(line, text);
  return line;
}

export function createPlay(deps: PlayDeps): Play {
  const { words } = deps;
  const own = words.shell.play;
  /** The dialog of „Zagraj” asking now, which a second press leaves alone. */
  let asking: AskingDialog | null = null;
  const ask = (spec: PlayDialog): AskingDialog => {
    const dialog = openEditorDialog({
      ...spec,
      width: DIALOG_WIDTH,
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      closed: () => {
        if (asking === dialog) asking = null;
      },
    });
    asking = dialog;
    return dialog;
  };
  const go = (mapId: string): void => deps.play({ mapId, stage: deps.stage(), subMap: deps.subMap });

  /** „Na tej mapie nie da się jeszcze zagrać”: the rows of Sprawdzenie that block play, each with the
   *  way to its fix, which closes the dialog first. */
  const refuse = (rows: readonly ProblemRow[]): void => {
    const said = own.refused;
    const count = rows.length;
    const dialog = ask({
      title: said.title,
      subtitle: formatMessage(pluralForm(count, said.count, bcp47Tag()), { count }),
      actions: { cancel: said.cancel, primary: { label: said.openCheck, run: deps.openCheck } },
    });
    const list = element('ul', 'editor-refusals__list editor-play__refusals');
    list.append(
      ...rows.slice(0, SHOWN_ROWS).map((row) => {
        const item = element('li', 'editor-refusals__row');
        item.innerHTML = GLYPH.warning;
        const text = element('span', '');
        write(text, deps.sentence(row));
        item.append(text);
        const fix = row.findings[0]?.fix ?? null;
        if (fix !== null) {
          const way = button('on-button editor-refusals__way');
          write(way, editorText(words, fix.label));
          way.addEventListener('click', () => {
            dialog.close();
            deps.open(row, 0);
          });
          item.append(way);
        }
        return item;
      }),
    );
    const more = count - SHOWN_ROWS;
    dialog.body.append(
      list,
      ...(more > 0
        ? [paragraph(formatMessage(pluralForm(more, said.more, bcp47Tag()), { count: more }))]
        : []),
      paragraph(said.note),
    );
  };

  /** The person's seat of a scenario where the editor meets the game: its name first, then the
   *  editor's number and the lobby's; null for a skirmish or a scenario without one. */
  const humanSeat = (): string | null => {
    const { meta, main } = deps.model;
    if (meta.kind !== 'scenario') return null;
    const entry = main.script.seats.find((seat) => seatControl(main.script, seat) === 'human');
    if (entry === undefined) return null;
    const { seat } = entry;
    const name = editorSeats(deps.model).name(seat) ?? '';
    return formatMessage(own.start.human, { name, seat, lobby: lobbySeatNumber(seat) });
  };

  /** „Zagraj na tej mapie”: what happens and how to come back, and for a copy the name its first save
   *  gives it (`copyName`); its primary saves and plays. */
  const explain = (copyName: string | null): void => {
    const said = own.start;
    const dialog = ask({
      title: said.title,
      actions: {
        cancel: said.cancel,
        primary: { label: said.confirm, run: () => deps.save.saveToPlay(go) },
      },
    });
    const human = humanSeat();
    dialog.body.append(
      paragraph(said.body),
      ...(copyName === null ? [] : [paragraph(formatMessage(said.copy, { name: copyName }))]),
      ...(human === null ? [] : [paragraph(human)]),
      paragraph(said.back, 'editor-play__back'),
    );
  };

  /** Whether the check or the name of a copy is being read for the dialog about to open. */
  let reading = false;
  const decide = async (): Promise<void> => {
    const blocking = await deps.blocking();
    // The editor may have been held meanwhile, on its way out or into the match.
    if (deps.held()) return;
    const step = playStep(blocking, deps.saved().failure);
    if (step === 'refuse') refuse(blocking);
    else if (step === 'unsaved') deps.save.saveToPlay(go);
    else if (deps.saved().stored) explain(null);
    else {
      const name = await deps.copyName();
      if (!deps.held()) explain(name);
    }
  };
  return {
    start() {
      // A dialog of its own asks already or is about to, or the editor is on its way into the match.
      if (asking !== null || reading || deps.held()) return;
      deps.commitTyping();
      reading = true;
      void decide().finally(() => {
        reading = false;
      });
    },
    dispose: () => asking?.close(),
  };
}
