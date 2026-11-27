import type { StageRefusals } from '@open-northland/data/map-format';
import type { MapModel, StageId } from '@open-northland/editor/model';
import { seatControl } from '@open-northland/editor/players';
import { lobbySeatNumber } from '../../../content/map/refusal-text.js';
import { element, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../i18n/index.js';
import type { EditorReturn } from '../../../view/editor-address.js';
import { refusalsOn } from '../check/game-refusals.js';
import { editorSeats, type RefusalWays, refusalRows } from '../check/refusal-notice.js';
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
/** The most reasons the refusal lists, the rest counted below them: an editor design value. */
const SHOWN_ROWS = 10;
/** The stage that counts every reason, as its tab does. */
const EVERY_REASON: StageId = 'check';

/** A dialog of „Zagraj”: what it says and its buttons. */
type PlayDialog = Pick<EditorDialogSpec, 'title' | 'subtitle'> & { readonly actions: DialogActions };

/** What „Zagraj” does now: list why the game refuses the map, ask after the refused write, or explain
 *  the match start and save. Only the game's own refusals stop it. */
export type PlayStep = 'refuse' | 'unsaved' | 'start';

export function playStep(refusals: readonly StageRefusals[], failure: SaveFailure | null): PlayStep {
  if (refusals.length > 0) return 'refuse';
  return failure === null ? 'start' : 'unsaved';
}

export interface PlayDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** Whether the library holds the map, and why its last write was refused. */
  readonly saved: () => { readonly stored: boolean; readonly failure: SaveFailure | null };
  readonly save: Pick<SaveState, 'saveToPlay'>;
  /** What the game refuses the open map for now. */
  readonly refusals: () => readonly StageRefusals[];
  /** Where each reason's fix is, and Sprawdzenie. */
  readonly ways: RefusalWays & { readonly openCheck: () => void };
  /** The stage open now, which the way back returns to. */
  readonly stage: () => StageId;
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
  const go = (mapId: string): void => deps.play({ mapId, stage: deps.stage() });

  /** „Na tej mapie nie da się jeszcze zagrać”: the notice's rows, each fix closing the dialog first. */
  const refuse = (refusals: readonly StageRefusals[]): void => {
    const said = own.refused;
    // Each reason is a row of its own, counted as the stage tabs count them.
    const count = refusalsOn(refusals, EVERY_REASON);
    const rows = refusals.flatMap((stage) =>
      stage.refusals.map((refusal): StageRefusals => ({ ...stage, refusals: [refusal], omitted: 0 })),
    );
    const dialog = ask({
      title: said.title,
      subtitle: formatMessage(pluralForm(count, said.count, bcp47Tag()), { count }),
      actions: { cancel: said.cancel, primary: { label: said.openCheck, run: deps.ways.openCheck } },
    });
    const list = element('ul', 'editor-refusals__list editor-play__refusals');
    list.append(
      ...refusalRows(rows.slice(0, SHOWN_ROWS), words, deps.model, {
        openUnfilled() {
          dialog.close();
          deps.ways.openUnfilled();
        },
        openRoster() {
          dialog.close();
          deps.ways.openRoster();
        },
        openSeat(seat) {
          dialog.close();
          deps.ways.openSeat(seat);
        },
        openPlan(seat, path) {
          dialog.close();
          deps.ways.openPlan(seat, path);
        },
      }),
    );
    const more = rows.length - SHOWN_ROWS;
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

  /** Whether the name of a copy is being read for the dialog about to open. */
  let naming = false;
  return {
    start() {
      // A dialog of its own asks already or is about to, or the editor is on its way into the match.
      if (asking !== null || naming || deps.held()) return;
      deps.commitTyping();
      const refusals = deps.refusals();
      const step = playStep(refusals, deps.saved().failure);
      if (step === 'refuse') refuse(refusals);
      else if (step === 'unsaved') deps.save.saveToPlay(go);
      else if (deps.saved().stored) explain(null);
      else {
        naming = true;
        void deps.copyName().then((name) => {
          naming = false;
          if (!deps.held()) explain(name);
        });
      }
    },
    dispose: () => asking?.close(),
  };
}
