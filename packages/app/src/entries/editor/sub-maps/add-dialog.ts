import { setDisabled, setHidden } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { messages } from '../../../i18n/index.js';
import { createMapFields, holdWhileRefused, type MapFieldValues } from '../first-screen/new-map-dialog.js';
import { openEditorDialog } from '../shell/dialog.js';
import { createNote } from '../shell/note.js';
import type { GroundSwatch } from '../view/ground-swatches.js';

/** Design px, as „Nowa mapa”: an editor design value. */
const DIALOG_WIDTH = 620;

export interface SubMapDialogDeps {
  readonly words: EditorMessages;
  /** The interface scale of the plane under it, which the dialog's own plane takes. */
  readonly scale: number;
  /** Each ground's swatch, once the pages give it. */
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** The name the dialog starts with. */
  readonly name: string;
  /** Why the map takes no sub-map of name `name`, in the author's words; null where it takes one. */
  readonly refusal: (name: string) => string | null;
  /** The sub-map the author asked for; the dialog has closed. */
  readonly create: (values: MapFieldValues) => void;
  readonly closed: () => void;
}

/**
 * „Nowa mapa podrzędna”: the size, the ground and the name of „Nowa mapa”, without its kind. A refused
 * side or name is said on its field's own line and holds „Dodaj mapę podrzędną”; Enter outside a choice
 * adds it.
 */
export function openSubMapDialog(deps: SubMapDialogDeps): { close(): void } {
  const { words } = deps;
  const own = words.subMaps.add;
  const dialog = openEditorDialog({
    title: own.title,
    subtitle: own.subtitle,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: deps.closed,
    actions: {
      cancel: words.first.newMap.cancel,
      primary: {
        label: own.create,
        run: () => {
          const asked = requested();
          if (asked !== null) deps.create(asked);
        },
      },
    },
  });
  holdWhileRefused(dialog.primary);
  const nameNote = createNote(true);
  const naming = { caption: own.name, name: deps.name };
  const fields = createMapFields(words, deps.swatches, naming, () => settle());
  dialog.body.append(...fields.rows, nameNote.element);
  settle();
  fields.name.focus();
  fields.name.select();

  /** What the rows ask for, null while a side or the name is refused. */
  function requested(): MapFieldValues | null {
    const read = fields.read();
    return read === null || deps.refusal(read.name) !== null ? null : read;
  }

  function settle(): void {
    const refused = deps.refusal(fields.name.value);
    if (refused === null) setHidden(nameNote.element, true);
    else nameNote.say(refused);
    setDisabled(dialog.primary, requested() === null);
  }

  return dialog;
}
