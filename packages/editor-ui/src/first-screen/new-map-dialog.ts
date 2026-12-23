import { type CellSize, MAP_KINDS, MAP_SIDE, readSide } from '@open-northland/editor/model';
import type { MapKind } from '@open-northland/editor/players';
import { groundPlanOf, type PictureColour, stretchedPlan } from '@open-northland/editor/terrain';
import { OFFERED_NAME_CHARS } from '@open-northland/editor/texts';
import { formatMessage } from '@open-northland/i18n';
import {
  button,
  element,
  setAttribute,
  setColourVar,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { openEditorDialog } from '../controls/dialog.js';
import { createNote } from '../controls/note.js';
import type { EditorMessages } from '../i18n/index.js';
import { groundName } from '../reading/grounds.js';
import type { GroundSwatch } from '../view/ground-swatches.js';
import { createPicturePanel, type ReadPicture } from './picture/panel.js';
import {
  DEFAULT_GROUND,
  DEFAULT_KIND,
  DEFAULT_SIDE,
  NEW_MAP_GROUNDS,
  type NewMapRequest,
  SIZE_PRESETS,
  type SizePreset,
  sideRefusalText,
  typedName,
} from './request.js';

/** Design px, an editor design value: room for the legend of „Własny obraz” in four columns. */
const DIALOG_WIDTH = 880;
/** Where a new map's terrain comes from: one ground of a size, or the author's own picture. */
const TERRAINS = ['plain', 'picture'] as const;
type TerrainChoice = (typeof TERRAINS)[number];
const CUSTOM = 'custom';
type SizeChoice = SizePreset | typeof CUSTOM;
const SIZE_CHOICES: readonly SizeChoice[] = [...SIZE_PRESETS.map((preset) => preset.id), CUSTOM];

export interface NewMapDialogDeps {
  readonly words: EditorMessages;
  /** The interface scale of the plane under it, which the dialog's own plane takes. */
  readonly scale: number;
  /** Each ground's swatch, once the pages give it. */
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** What „Własny obraz” reads a picture by: the legend of the content's grounds, and the swatches of
   *  its grounds, asked for once the author first picks it. */
  readonly picture: {
    readonly legend: readonly PictureColour[];
    readonly swatches: () => Promise<ReadonlyMap<string, GroundSwatch>>;
  };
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
  /** The rows of `rows` the size takes. */
  readonly sizeRows: readonly HTMLElement[];
  /** The rows of `rows` between the size and the name: what the ground takes. */
  readonly groundRows: readonly HTMLElement[];
  /** What the rows hold, null while a side is refused. */
  read(): MapFieldValues | null;
  /** Shows `size` as the author's own sides, unless the author chose a size since the rows opened. */
  offerSize(size: CellSize): void;
  /** The name field, the keyboard's first stop. */
  readonly name: HTMLInputElement;
}

/**
 * A preset size or one of the author's own up to 1500 cells a side, the ground the map starts as with a piece
 * of its texture, and the name under `caption`, which starts as `name`. A side the editor refuses is said on
 * its field's own line. `changed` is told whenever what the rows hold may have changed. Each row of choices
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
  /** Whether the author chose a size, which an offered one then leaves alone. */
  let sizeChosen = false;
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
      sizeChosen = true;
      settle();
      if (each === CUSTOM) width.input.focus();
    },
  );
  const sideField = (caption: string) => {
    const wrap = element('label', 'editor-first__side');
    const text = element('span', '');
    write(text, caption);
    const input = quietTextField(element('input', 'editor-textfield editor-number'));
    input.type = 'text';
    input.inputMode = 'numeric';
    input.value = String(DEFAULT_SIDE);
    const note = createNote(true);
    input.addEventListener('input', () => {
      sizeChosen = true;
      settle();
    });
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
      const chip = element('i', 'editor-groundchip editor-first__chip');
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
      if (swatch.picture !== undefined) chip.style.backgroundImage = `url("${swatch.picture}")`;
    }
  });

  const nameField = element('label', 'editor-first__name');
  const nameCaption = element('span', '');
  write(nameCaption, caption);
  const nameInput = quietTextField(element('input', 'editor-textfield editor-first__nameinput'));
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
  function offerSize(offered: CellSize): void {
    if (sizeChosen) return;
    size = CUSTOM;
    width.input.value = String(offered.width);
    height.input.value = String(offered.height);
    sizes.show();
    settle();
  }
  showSides();
  const sizeRows = [label(own.size), sizes.row, custom];
  const groundRows = [label(own.ground), grounds.row];
  return {
    rows: [...sizeRows, ...groundRows, nameField],
    sizeRows,
    groundRows,
    read,
    offerSize,
    name: nameInput,
  };
}

/**
 * „Nowa mapa”: the kind with its sentence, where the terrain comes from, then the size, the ground and
 * the name of {@link createMapFields}, or „Własny obraz” in place of the ground, whose picture offers
 * its size and names the map after its file while the author kept the default name. A refused side or no
 * picture read holds „Utwórz mapę”; Enter outside a choice creates the map.
 */
export function openNewMapDialog(deps: NewMapDialogDeps): { close(): void } {
  const { words } = deps;
  const own = words.first.newMap;
  let kind: MapKind = DEFAULT_KIND;
  let terrain: TerrainChoice = 'plain';

  const dialog = openEditorDialog({
    title: own.title,
    subtitle: own.subtitle,
    width: DIALOG_WIDTH,
    scale: deps.scale,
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
  const label = element('h3', 'editor-first__label');
  write(label, own.kind);
  const kinds = choiceRow(
    own.kind,
    MAP_KINDS,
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
  const terrainLabel = element('h3', 'editor-first__label');
  write(terrainLabel, own.terrain);
  const terrains = choiceRow(
    own.terrain,
    TERRAINS,
    (each, tile) => {
      const terrainName = element('b', '');
      write(terrainName, own.terrains[each].name);
      const note = element('small', '');
      write(note, own.terrains[each].note);
      tile.append(terrainName, note);
    },
    () => terrain,
    (each) => {
      terrain = each;
      showTerrain();
    },
  );
  terrains.row.classList.add('editor-first__tiles--kind');
  const naming = { caption: own.name, name: words.shell.blankMap };
  /** Whether the rows ask for a map: no side is refused and, for „Własny obraz”, a picture is read. */
  const ready = (): boolean => fields.read() !== null && (terrain === 'plain' || picture.read() !== null);
  const settle = (): void => {
    setDisabled(dialog.primary, !ready());
    picture.resized();
  };
  const fields = createMapFields(words, deps.swatches, naming, settle);
  const plain = element('div', 'editor-first__plain');
  plain.append(...fields.groundRows);
  /** The name the last picture gave the map, which the next picture may replace. */
  let pictureName: string | null = null;
  const picture = createPicturePanel({
    words,
    legend: deps.picture.legend,
    swatches: deps.picture.swatches,
    size: () => fields.read()?.size ?? null,
    changed: (read) => {
      nameAfter(read);
      if (read !== null) fields.offerSize(read.plan.size);
      settle();
    },
  });
  dialog.body.append(
    label,
    kinds.row,
    terrainLabel,
    terrains.row,
    ...fields.sizeRows,
    plain,
    picture.element,
    ...fields.rows.slice(-1),
  );
  showTerrain();
  fields.name.focus();
  fields.name.select();

  function showTerrain(): void {
    setHidden(plain, terrain !== 'plain');
    setHidden(picture.element, terrain !== 'picture');
    if (terrain === 'picture') picture.shown();
    settle();
  }

  /** A picture names the map after its file while the name is the default one or a picture's. */
  function nameAfter(read: ReadPicture | null): void {
    if (read === null) return;
    const typed = fields.name.value;
    if (typed !== words.shell.blankMap && typed !== pictureName) return;
    pictureName = typedName(read.name);
    if (pictureName === '') return;
    fields.name.value = pictureName;
  }

  /** The map the rows ask for, null while a side is refused or no picture is read. */
  function requested(): NewMapRequest | null {
    const name = typedName(fields.name.value);
    const named = name === words.shell.blankMap ? '' : name;
    const read = fields.read();
    if (read === null) return null;
    if (terrain === 'plain') return { kind, ...read, name: named };
    const plan = picture.read()?.plan;
    if (plan === undefined) return null;
    return {
      kind,
      size: read.size,
      ground: DEFAULT_GROUND,
      name: named,
      picture: stretchedPlan(groundPlanOf(plan, DEFAULT_GROUND), read.size),
    };
  }

  return dialog;
}
