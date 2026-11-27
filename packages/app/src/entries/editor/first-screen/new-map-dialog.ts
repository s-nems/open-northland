import { MAP_SIDE } from '@open-northland/editor/model';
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

/**
 * „Nowa mapa” (UI.md "First screen, library, dialogs"): the kind with its sentence, a preset size or
 * one of the author's own up to 1000 cells a side, the ground the whole map starts as with a piece of
 * its texture, and the name. A side the editor refuses is said on its field's own line and holds
 * „Utwórz mapę”; Enter outside a choice creates the map. Each row of choices is one tab stop walked
 * with the arrows.
 */
export function openNewMapDialog(deps: NewMapDialogDeps): { close(): void } {
  const { words } = deps;
  const own = words.first.newMap;
  let kind: MapKind = DEFAULT_KIND;
  let size: SizeChoice = SIZE_PRESETS.find((preset) => preset.side === DEFAULT_SIDE)?.id ?? CUSTOM;
  let ground: string = DEFAULT_GROUND;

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
  const { primary } = dialog;
  // A held button keeps the dialog open: its press does nothing.
  primary.addEventListener(
    'click',
    (event) => {
      if (!isDisabled(primary)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    { capture: true },
  );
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

  const kinds = choiceRow(
    own.kind,
    KINDS,
    (each, tile) => {
      const name = element('b', '');
      write(name, own.kinds[each].name);
      tile.append(name, small(own.kinds[each].note));
    },
    () => kind,
    (each) => {
      kind = each;
    },
  );
  kinds.row.classList.add('editor-first__tiles--kind');

  const sizes = choiceRow(
    own.size,
    SIZE_CHOICES,
    (each, tile) => {
      const name = element('b', '');
      write(name, own.sizes[each]);
      const preset = SIZE_PRESETS.find((one) => one.id === each);
      tile.append(
        name,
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
      const name = element('span', '');
      const groundLabel = groundName(words.terrain, each);
      write(name, groundLabel);
      setTip(tile, formatMessage(own.groundTip, { ground: groundLabel }));
      tile.append(chip, name);
    },
    () => ground,
    (each) => {
      ground = each;
    },
  );
  grounds.row.classList.add('editor-first__tiles--ground');
  void deps.swatches.then((swatches) => {
    for (const tile of grounds.tiles) {
      const swatch = swatches.get(tile.dataset.choice ?? '');
      const chip = tile.querySelector<HTMLElement>('.editor-first__chip');
      if (swatch === undefined || chip === null) continue;
      if (swatch.colour !== undefined) setColourVar(chip, '--editor-ground', swatch.colour);
      chip.style.backgroundImage = `url("${swatch.page}")`;
      chip.style.backgroundPosition = `${-swatch.x}px ${-swatch.y}px`;
    }
  });

  const nameField = element('label', 'editor-first__name');
  const nameCaption = element('span', '');
  write(nameCaption, own.name);
  const name = quietTextField(element('input', 'editor-first__nameinput'));
  name.maxLength = OFFERED_NAME_CHARS;
  name.value = words.shell.blankMap;
  nameField.append(nameCaption, name);

  dialog.body.append(
    label(own.kind),
    kinds.row,
    label(own.size),
    sizes.row,
    custom,
    label(own.ground),
    grounds.row,
    nameField,
  );
  settle();
  name.focus();
  name.select();

  /** The sides the size choice gives, or the fields' sides, null while one of them is refused. */
  function requested(): NewMapRequest | null {
    const preset = SIZE_PRESETS.find((one) => one.id === size);
    const typed = typedName(name.value);
    const request = (w: number, h: number): NewMapRequest => ({
      kind,
      size: { width: w, height: h },
      ground,
      name: typed === words.shell.blankMap ? '' : typed,
    });
    if (preset !== undefined) return request(preset.side, preset.side);
    const [w, h] = [readSide(width.input.value), readSide(height.input.value)];
    return 'side' in w && 'side' in h ? request(w.side, h.side) : null;
  }

  function settle(): void {
    const typed = size === CUSTOM;
    setHidden(custom, !typed);
    for (const field of [width, height]) {
      const read = readSide(field.input.value);
      if (typed && 'refused' in read) field.note.say(sideRefusalText(read.refused, words.terrain.resize));
      else setHidden(field.note.element, true);
    }
    setDisabled(primary, requested() === null);
  }

  return dialog;
}
