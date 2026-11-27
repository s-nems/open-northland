import { type CellSize, MAP_SIDE } from '@open-northland/editor/model';
import type { MapKind } from '@open-northland/editor/players';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setColourVar,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage, messages } from '../../../i18n/index.js';
import { readSide, sideRefusalText } from '../controls/side.js';
import { openEditorDialog } from '../shell/dialog.js';
import { createNote } from '../shell/note.js';
import { groundName } from '../stages/terrain/options.js';
import { OFFERED_NAME_CHARS } from '../stages/texts/map-tab.js';
import type { GroundSwatch } from '../view/ground-swatches.js';
import {
  DEFAULT_GROUND,
  DEFAULT_KIND,
  DEFAULT_SIDE,
  NEW_MAP_GROUNDS,
  type NewMapRequest,
  SIZE_PRESETS,
  type SizePreset,
  typedName,
} from './request.js';

/** Design px, an editor design value. */
const DIALOG_WIDTH = 620;
const KINDS: readonly MapKind[] = ['skirmish', 'scenario'];
const CUSTOM = 'custom';
type SizeChoice = SizePreset | typeof CUSTOM;
const SIZE_CHOICES: readonly SizeChoice[] = [...SIZE_PRESETS.map((preset) => preset.id), CUSTOM];

export interface NewMapDialogDeps {
  readonly words: EditorMessages;
  /** The interface scale of the plane under it, which the dialog's own plane takes. */
  readonly scale: number;
  /** Each ground's swatch, once the pages give it. */
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** The new map the author asked for; the dialog has closed. */
  readonly create: (request: NewMapRequest) => void;
  readonly closed: () => void;
}

/** One row of choices: one tab stop whose arrows move the choice, as a radio group. */
function choiceRow<Choice extends string>(
  label: string,
  choices: readonly Choice[],
  draw: (choice: Choice, tile: HTMLButtonElement) => void,
  chosen: () => Choice,
  choose: (choice: Choice) => void,
) {
  const row = element('div', 'editor-first__tiles');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', label);
  const tiles = choices.map((choice) => {
    const tile = button('editor-first__tile');
    tile.setAttribute('role', 'radio');
    tile.dataset.choice = choice;
    draw(choice, tile);
    tile.addEventListener('click', () => {
      choose(choice);
      show();
    });
    row.append(tile);
    return tile;
  });
  const show = (): void => {
    for (const [at, tile] of tiles.entries()) {
      const on = choices[at] === chosen();
      setAttribute(tile, 'aria-checked', String(on));
      tile.tabIndex = on ? 0 : -1;
    }
  };
  row.addEventListener('keydown', (event) => {
    const at = choices.indexOf(chosen());
    const steps: Readonly<Record<string, number>> = {
      ArrowLeft: -1,
      ArrowUp: -1,
      ArrowRight: 1,
      ArrowDown: 1,
      Home: -at,
      End: choices.length - 1 - at,
    };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = choices[Math.min(choices.length - 1, Math.max(0, at + step))];
    if (next === undefined) return;
    choose(next);
    show();
    tiles[choices.indexOf(next)]?.focus();
  });
  show();
  return { row, tiles, show };
}

/** What the size, ground and name rows hold: a size the editor takes, one ground and the name as its
 *  field takes it. */
export interface MapFieldValues {
  readonly size: CellSize;
  readonly ground: string;
  readonly name: string;
}

/** The rows „Nowa mapa” and „Nowa mapa podrzędna” share. */
export interface MapFields {
  /** The size row, the author's own sides, the ground row and the name, in order. */
  readonly rows: readonly HTMLElement[];
  /** What the rows hold, null while a side is refused. */
  read(): MapFieldValues | null;
  /** The name field, the keyboard's first stop. */
  readonly name: HTMLInputElement;
}

/**
 * A preset size or one of the author's own up to 1000 cells a side, the ground the map starts as with
 * a piece of its texture, and the name under `caption`, which starts as `name`. A side the editor refuses is said on its
 * field's own line. `changed` is told whenever what the rows hold may have changed. Each row of choices
 * is one tab stop walked with the arrows.
 */
export function createMapFields(
  words: EditorMessages,
  swatches: Promise<ReadonlyMap<string, GroundSwatch>>,
  { caption, name }: { readonly caption: string; readonly name: string },
  changed: () => void,
): MapFields {
  const own = words.first.newMap;
  let size: SizeChoice = SIZE_PRESETS.find((preset) => preset.side === DEFAULT_SIDE)?.id ?? CUSTOM;
  let ground: string = DEFAULT_GROUND;
  const label = (text: string): HTMLElement => {
    const node = element('h3', 'editor-first__label');
    write(node, text);
    return node;
  };
  const small = (text: string): HTMLElement => {
    const node = element('small', '');
    write(node, text);
    return node;
  };

  const sizes = choiceRow(
    own.size,
    SIZE_CHOICES,
    (each, tile) => {
      const sizeName = element('b', '');
      write(sizeName, own.sizes[each]);
      const preset = SIZE_PRESETS.find((one) => one.id === each);
      tile.append(
        sizeName,
        small(
          preset === undefined
            ? formatMessage(own.customNote, { least: MAP_SIDE.least, most: MAP_SIDE.most })
            : formatMessage(own.cells, { width: preset.side, height: preset.side }),
        ),
      );
    },
    () => size,
    (each) => {
      size = each;
      settle();
      if (each === CUSTOM) width.input.focus();
    },
  );
  const sideField = (caption: string) => {
    const wrap = element('label', 'editor-first__side');
    const text = element('span', '');
    write(text, caption);
    const input = quietTextField(element('input', 'editor-number'));
    input.type = 'text';
    input.inputMode = 'numeric';
    input.value = String(DEFAULT_SIDE);
    const note = createNote(true);
    input.addEventListener('input', () => settle());
    wrap.append(text, input);
    return { wrap, input, note };
  };
  const width = sideField(own.width);
  const height = sideField(own.height);
  const custom = element('div', 'editor-first__custom');
  const fields = element('div', 'editor-first__sides');
  fields.append(width.wrap, height.wrap);
  custom.append(fields, width.note.element, height.note.element);

  const grounds = choiceRow(
    own.ground,
    NEW_MAP_GROUNDS,
    (each, tile) => {
      const chip = element('i', 'editor-first__chip');
      const groundText = element('span', '');
      const groundLabel = groundName(words.terrain, each);
      write(groundText, groundLabel);
      setTip(tile, formatMessage(own.groundTip, { ground: groundLabel }));
      tile.append(chip, groundText);
    },
    () => ground,
    (each) => {
      ground = each;
    },
  );
  grounds.row.classList.add('editor-first__tiles--ground');
  void swatches.then((held) => {
    for (const tile of grounds.tiles) {
      const swatch = held.get(tile.dataset.choice ?? '');
      const chip = tile.querySelector<HTMLElement>('.editor-first__chip');
      if (swatch === undefined || chip === null) continue;
      if (swatch.colour !== undefined) setColourVar(chip, '--editor-ground', swatch.colour);
      chip.style.backgroundImage = `url("${swatch.page}")`;
      chip.style.backgroundPosition = `${-swatch.x}px ${-swatch.y}px`;
    }
  });

  const nameField = element('label', 'editor-first__name');
  const nameCaption = element('span', '');
  write(nameCaption, caption);
  const nameInput = quietTextField(element('input', 'editor-first__nameinput'));
  nameInput.maxLength = OFFERED_NAME_CHARS;
  nameInput.value = name;
  nameInput.addEventListener('input', changed);
  nameField.append(nameCaption, nameInput);

  function read(): MapFieldValues | null {
    const preset = SIZE_PRESETS.find((one) => one.id === size);
    const typed = typedName(nameInput.value);
    if (preset !== undefined)
      return { size: { width: preset.side, height: preset.side }, ground, name: typed };
    const [w, h] = [readSide(width.input.value), readSide(height.input.value)];
    return 'side' in w && 'side' in h
      ? { size: { width: w.side, height: h.side }, ground, name: typed }
      : null;
  }

  /** The author's own sides show for that choice, each with what it refuses. */
  function showSides(): void {
    const typed = size === CUSTOM;
    setHidden(custom, !typed);
    for (const field of [width, height]) {
      const sideRead = readSide(field.input.value);
      if (typed && 'refused' in sideRead)
        field.note.say(sideRefusalText(sideRead.refused, words.terrain.resize));
      else setHidden(field.note.element, true);
    }
  }
  function settle(): void {
    showSides();
    changed();
  }
  showSides();
  return {
    rows: [label(own.size), sizes.row, custom, label(own.ground), grounds.row, nameField],
    read,
    name: nameInput,
  };
}

/**
 * „Nowa mapa” (UI.md "First screen, library, dialogs"): the kind with its sentence, then the size, the
 * ground and the name of {@link createMapFields}. A refused side holds „Utwórz mapę”; Enter outside a
 * choice creates the map.
 */
export function openNewMapDialog(deps: NewMapDialogDeps): { close(): void } {
  const { words } = deps;
  const own = words.first.newMap;
  let kind: MapKind = DEFAULT_KIND;

  const dialog = openEditorDialog({
    title: own.title,
    subtitle: own.subtitle,
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: deps.closed,
    actions: {
      cancel: own.cancel,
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
  const label = element('h3', 'editor-first__label');
  write(label, own.kind);
  const kinds = choiceRow(
    own.kind,
    KINDS,
    (each, tile) => {
      const kindName = element('b', '');
      write(kindName, own.kinds[each].name);
      const note = element('small', '');
      write(note, own.kinds[each].note);
      tile.append(kindName, note);
    },
    () => kind,
    (each) => {
      kind = each;
    },
  );
  kinds.row.classList.add('editor-first__tiles--kind');
  const naming = { caption: own.name, name: words.shell.blankMap };
  const fields = createMapFields(words, deps.swatches, naming, () =>
    setDisabled(dialog.primary, requested() === null),
  );
  dialog.body.append(label, kinds.row, ...fields.rows);
  setDisabled(dialog.primary, requested() === null);
  fields.name.focus();
  fields.name.select();

  /** The map the rows ask for, null while a side is refused. */
  function requested(): NewMapRequest | null {
    const read = fields.read();
    if (read === null) return null;
    return { kind, ...read, name: read.name === words.shell.blankMap ? '' : read.name };
  }

  return dialog;
}

/** A primary button held by `setDisabled` keeps its dialog open: its press does nothing. */
export function holdWhileRefused(primary: HTMLButtonElement): void {
  primary.addEventListener(
    'click',
    (event) => {
      if (!isDisabled(primary)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  );
}
