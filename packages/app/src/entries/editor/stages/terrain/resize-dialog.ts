import type { History } from '@open-northland/editor/history';
import {
  type CellSize,
  MAP_SIDE,
  type MapModel,
  RESIZE_ANCHORS,
  type ResizeAnchor,
  type ResizeFrame,
  type SideRefusal,
  sideRefusal,
} from '@open-northland/editor/model';
import type { ObjectCategory } from '@open-northland/editor/objects';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  commitResize,
  type GroundRules,
  losesAnything,
  planResize,
  previewResize,
  type ResizePreview,
} from '@open-northland/editor/terrain';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { openEditorDialog } from '../../shell/dialog.js';
import { createNote } from '../../shell/note.js';
import { emptiedLines, lostLines, rowsMovedOver, sideLines, strayLines } from './resize-lines.js';

/** Design px of the dialog and of its picture, whose size never follows the map's: editor design values. */
const DIALOG_WIDTH = 640;
const PICTURE_PX = 168;
/** The picker's cells a row. */
const ANCHOR_COLUMNS = 3;
/** The side the picker starts on: the map grows or shrinks evenly round its middle. */
const FIRST_ANCHOR: ResizeAnchor = 'c';
const WHOLE = /^\s*-?\d+\s*$/;

export interface ResizeDialogDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly history: History;
  readonly rules: GroundRules;
  /** The category of a landscape kind by its name, as the Obiekty catalogue shows it; „Inne” for one the
   *  content lacks. */
  readonly categoryOf: (name: string) => ObjectCategory;
  readonly isHeadquarters: HeadquartersTest;
  /** The interface scale of the editor's plane, which the dialog's own plane takes. */
  readonly scale: number;
  readonly closed: () => void;
}

/** A side as typed: its number, or why the field refuses it. */
type ReadSide = { readonly side: number } | { readonly refused: SideRefusal };

function readSide(typed: string): ReadSide {
  const side = WHOLE.test(typed) ? Number(typed) : Number.NaN;
  const refused = sideRefusal(side);
  return refused === null ? { side } : { refused };
}

/**
 * „Zmień rozmiar mapy” (UI.md "First screen, library, dialogs"): the new size in cells, 60 to 1000 a
 * side, the side that stays in place on a nine-way picker, a picture of the map against the new frame
 * drawn at the dialog's own size, what each side gains or loses, and everything a crop cuts off with its
 * count by kind and the rules each cut place leaves with an empty field. A size a field refuses is said
 * on the field's own line and holds the button. A crop that cuts something off is confirmed only by its
 * marked button, never by Enter. The resize is one undo step; the dialog closes on any other change of
 * the map, which its list would no longer tell.
 */
export function openResizeDialog(deps: ResizeDialogDeps): { close(): void } {
  const { words, model } = deps;
  const own = words.terrain.resize;
  const tag = bcp47Tag();
  const counted = (
    forms: PluralForms,
    count: number,
    values: Readonly<Record<string, string | number>> = {},
  ) => formatMessage(pluralForm(count, forms, tag), { count, ...values });
  const current: CellSize = { width: model.main.terrain.width, height: model.main.terrain.height };
  let anchor: ResizeAnchor = FIRST_ANCHOR;
  let preview: ResizePreview | null = null;
  let cuts = false;

  const dialog = openEditorDialog({
    title: own.title,
    subtitle: formatMessage(own.subtitle, { ...current }),
    width: DIALOG_WIDTH,
    scale: deps.scale,
    closeLabel: messages().hud.shell.close,
    closed: () => {
      stopListening();
      deps.closed();
    },
    actions: {
      cancel: own.cancel,
      primary: {
        label: own.confirm,
        run: () => {
          const request = requested();
          if (request === null) return;
          commitResize(model, deps.history, deps.rules, planResize(model, null, request));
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
  // The list tells the map as it stands; any change of it, an undo too, makes it stale.
  const stopListening = model.listen(() => dialog.close());

  const field = (label: string, value: number) => {
    const wrap = element('label', 'editor-resize__field');
    const caption = element('span', '');
    write(caption, label);
    const input = quietTextField(element('input', 'editor-number editor-resize__number'));
    input.type = 'text';
    input.inputMode = 'numeric';
    input.value = String(value);
    const note = createNote(true);
    wrap.append(caption, input);
    return { wrap, input, note };
  };
  const width = field(own.width, current.width);
  const height = field(own.height, current.height);
  const range = element('p', 'editor-note');
  write(range, formatMessage(own.range, { least: MAP_SIDE.least, most: MAP_SIDE.most }));

  const anchorLabel = element('h3', 'editor-resize__label');
  write(anchorLabel, own.anchor);
  const picker = element('div', 'editor-resize__anchors');
  picker.setAttribute('role', 'radiogroup');
  picker.setAttribute('aria-label', own.anchor);
  const anchors = RESIZE_ANCHORS.map((id) => {
    const choice = button('editor-resize__anchor');
    choice.setAttribute('role', 'radio');
    choice.setAttribute('aria-label', own.anchors[id]);
    setTip(choice, own.anchors[id]);
    choice.dataset.anchor = id;
    choice.addEventListener('click', () => choose(id, false));
    return choice;
  });
  picker.append(...anchors);
  picker.addEventListener('keydown', (event) => {
    const at = RESIZE_ANCHORS.indexOf(anchor);
    const steps: Readonly<Record<string, number>> = {
      ArrowLeft: at % ANCHOR_COLUMNS === 0 ? 0 : -1,
      ArrowRight: at % ANCHOR_COLUMNS === ANCHOR_COLUMNS - 1 ? 0 : 1,
      ArrowUp: at < ANCHOR_COLUMNS ? 0 : -ANCHOR_COLUMNS,
      ArrowDown: at >= RESIZE_ANCHORS.length - ANCHOR_COLUMNS ? 0 : ANCHOR_COLUMNS,
      Home: -at,
      End: RESIZE_ANCHORS.length - 1 - at,
    };
    const step = steps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = RESIZE_ANCHORS[at + step];
    if (next !== undefined) choose(next, true);
  });

  const pictureLabel = element('h3', 'editor-resize__label');
  write(pictureLabel, own.picture);
  const picture = element('div', 'editor-resize__picture');
  picture.setAttribute('aria-hidden', 'true');
  const oldMap = element('i', 'editor-resize__old');
  const newMap = element('i', 'editor-resize__new');
  picture.append(oldMap, newMap);
  const legend = element('p', 'editor-note');
  write(legend, own.legend);

  const summary = element('div', 'editor-resize__summary');
  summary.setAttribute('aria-live', 'polite');
  const enterNote = createNote();

  const controls = element('div', 'editor-resize__controls');
  controls.append(
    width.wrap,
    width.note.element,
    height.wrap,
    height.note.element,
    range,
    anchorLabel,
    picker,
  );
  const shown = element('div', 'editor-resize__shown');
  shown.append(pictureLabel, picture, legend);
  const layout = element('div', 'editor-resize');
  layout.append(controls, shown);
  dialog.body.append(layout, summary, enterNote.element);

  /** The request the fields and the picker make, or null while a field refuses its side. */
  function requested() {
    const sides = [readSide(width.input.value), readSide(height.input.value)] as const;
    const [w, h] = sides;
    if (!('side' in w) || !('side' in h)) return null;
    return { width: w.side, height: h.side, anchor };
  }

  /** Why the field refuses its side, in the field's own words; null for a side it takes. */
  function refusalText(read: ReadSide, was: number): string | null {
    if (!('refused' in read)) return null;
    const bounds = { least: MAP_SIDE.least, most: MAP_SIDE.most };
    if (read.refused === 'tooLarge' && was >= MAP_SIDE.most) return formatMessage(own.refusals.atCap, bounds);
    return formatMessage(own.refusals[read.refused], bounds);
  }

  function choose(next: ResizeAnchor, focus: boolean): void {
    anchor = next;
    settle();
    if (focus) anchors[RESIZE_ANCHORS.indexOf(next)]?.focus();
  }

  function settle(): void {
    for (const [at, choice] of anchors.entries()) {
      const on = RESIZE_ANCHORS[at] === anchor;
      setAttribute(choice, 'aria-checked', String(on));
      choice.tabIndex = on ? 0 : -1;
    }
    const reads = [
      [width, readSide(width.input.value), current.width],
      [height, readSide(height.input.value), current.height],
    ] as const;
    for (const [{ note }, read, was] of reads) {
      const refused = refusalText(read, was);
      if (refused === null) note.element.hidden = true;
      else note.say(refused);
    }
    const request = requested();
    preview = request === null ? null : previewResize(model, null, request);
    const same =
      preview !== null && preview.frame.width === current.width && preview.frame.height === current.height;
    cuts = preview !== null && losesAnything(preview.lost);
    drawPicture(preview?.frame ?? null);
    writeSummary(preview, same);
    primary.classList.toggle('editor-danger', cuts);
    write(primary, cuts ? own.confirmCut : own.confirm);
    const held = preview === null || same;
    setDisabled(primary, held);
    const range = formatMessage(own.range, { least: MAP_SIDE.least, most: MAP_SIDE.most });
    setTip(primary, held ? (preview === null ? range : own.same) : '');
    enterNote.element.hidden = true;
  }

  /** The old map and the new frame, scaled into the picture's own size. */
  function drawPicture(frame: ResizeFrame | null): void {
    newMap.hidden = frame === null;
    const next = frame ?? { width: current.width, height: current.height, west: 0, north: 0 };
    const minX = Math.min(0, -next.west);
    const minY = Math.min(0, -next.north);
    const maxX = Math.max(current.width, next.width - next.west);
    const maxY = Math.max(current.height, next.height - next.north);
    const scale = PICTURE_PX / Math.max(maxX - minX, maxY - minY);
    const left = (PICTURE_PX - (maxX - minX) * scale) / 2 - minX * scale;
    const top = (PICTURE_PX - (maxY - minY) * scale) / 2 - minY * scale;
    const place = (node: HTMLElement, x: number, y: number, w: number, h: number) => {
      node.style.left = `${left + x * scale}px`;
      node.style.top = `${top + y * scale}px`;
      node.style.width = `${w * scale}px`;
      node.style.height = `${h * scale}px`;
    };
    place(oldMap, 0, 0, current.width, current.height);
    place(newMap, -next.west, -next.north, next.width, next.height);
  }

  function writeSummary(shown: ResizePreview | null, same: boolean): void {
    summary.replaceChildren();
    const paragraph = (text: string, className = '') => {
      const line = element('p', className);
      write(line, text);
      summary.append(line);
    };
    if (shown === null) return;
    if (same) {
      paragraph(own.same);
      return;
    }
    const { frame } = shown;
    for (const line of sideLines(own, current, frame)) paragraph(line);
    if (frame.width > current.width || frame.height > current.height) paragraph(own.newCells, 'editor-note');
    if (rowsMovedOver(current, frame, anchor)) paragraph(own.rowPairs, 'editor-note');
    const cutsSomewhere =
      frame.width < current.width || frame.height < current.height || frame.west < 0 || frame.north < 0;
    if (cutsSomewhere) {
      const items = lostLines({ ...deps, script: model.main.script }, shown.lost);
      if (items.length === 0) paragraph(own.nothingLost);
      else {
        paragraph(own.lost, 'editor-resize__lost');
        const list = element('ul', 'editor-dialog__list');
        for (const item of items) {
          const row = element('li', '');
          write(row, item);
          list.append(row);
        }
        summary.append(list);
        for (const line of emptiedLines(own, shown.lost)) paragraph(line, 'editor-note');
      }
    }
    for (const line of strayLines(own, shown.strays)) paragraph(line, 'editor-note');
    if (shown.rawLines > 0) paragraph(counted(own.rawLines, shown.rawLines), 'editor-note');
    paragraph(own.undo, 'editor-note');
  }

  for (const { input } of [width, height]) {
    input.addEventListener('input', settle);
    // Enter in a field takes its value; it never confirms the dialog.
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.stopPropagation();
      event.preventDefault();
      settle();
    });
  }
  // A crop that cuts something off takes a press of its own button, never Enter.
  dialog.window.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !cuts) return;
    if (event.target instanceof Element && event.target.closest('button') !== null) return;
    event.stopPropagation();
    event.preventDefault();
    enterNote.say(own.cutNeedsClick);
  });
  settle();
  width.input.focus();
  width.input.select();
  return dialog;
}
