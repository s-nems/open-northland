import { isFieldKey } from '@open-northland/ui/hotkeys';
import { GLYPH } from '@open-northland/ui/icons';
import { navBeamRect } from '@open-northland/ui/layout/nav-beam';
import { onPlaneResize, planeSize } from '@open-northland/ui/layout/plane-size';
import { SELECTION_PANEL_W, TOP_BAR_HEIGHT } from '@open-northland/ui/layout/regions';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setClass,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { attachTipLayer, type TipChip } from '@open-northland/ui/parts/tip-layer';
import { WINDOW_ORNAMENTS } from '@open-northland/ui/symbols';
import { type ClientRect, closePortraitHole, cutPortraitHole } from './portrait-hole.js';
import { createUnderlayCut } from './underlay-cut.js';

/** Design px between the summary bar and the panel's top when the panel is as tall as it gets. */
const SELECTION_TOP_GAP_PX = 16;

/** The panel's design-px width. */
export { SELECTION_PANEL_W } from '@open-northland/ui/layout/regions';

/** The panel painted out of sight for its warm-up frame (foundation.css). */
const WARM_CLASS = 'on-selection--warm';
/** The fill's hole over the portrait frame (foundation.css `--hole-*`). */
const HOLE = 'hole';

/** Design px the panel stands above the plane's bottom: the beam's height when the beam reaches under
 *  the panel's column on a narrow plane, else none. */
function selectionBottomInset(plane: { readonly width: number; readonly height: number }): number {
  const beam = navBeamRect(plane, 1);
  return beam.x + beam.w > plane.width - SELECTION_PANEL_W ? beam.h : 0;
}

/** A medallion that gives orders: its tooltip, and why it is faded while the seat's orders are refused. */
export interface HeadOrder {
  readonly tooltip: string;
  readonly refused?: string | undefined;
}

/** The head of the selected thing: the gold orders medallion at the left, when the thing takes orders,
 *  the kicker (with browsing), the title (with rename) and the meta line centred, the close at the
 *  right. */
export interface SelectionHeadModel {
  /** Empty with no browse hides the kicker's line. */
  readonly kicker: string;
  /** The chevrons and "i / n" over the kicker's peers; null shows the kicker alone. */
  readonly browse: {
    readonly index: number;
    readonly count: number;
    readonly prevTooltip: string;
    readonly nextTooltip: string;
    readonly kickerTooltip: string;
  } | null;
  readonly title: string;
  /** The pen's tooltip, the longest name the field takes and the name the field opens on (the player's
   *  own, not the title it shows beside the generated one); null keeps the title read-only. */
  readonly rename: { readonly tooltip: string; readonly maxLength: number; readonly current: string } | null;
  readonly meta: string | null;
  /** The orders medallion's tooltip, which names the ring's hotkey; null blanks its place. */
  readonly orders: HeadOrder | null;
  /** The change-profession medallion's tooltip, which names the picker's hotkey; null or absent hides
   *  it. Only a panel with an `onProfession` handler has the medallion. */
  readonly profession?: HeadOrder | null;
  readonly labels: {
    readonly close: string;
    readonly prev: string;
    readonly next: string;
  };
}

/** Where the orders medallion was pressed, in client (CSS) px: the ring opens around it. */
export interface OrdersPress {
  readonly x: number;
  readonly y: number;
}

/** A panel leaves out what its head never offers. */
export interface SelectionPanelHandlers {
  readonly onBrowse?: (step: 1 | -1) => void;
  readonly onOrders?: (press: OrdersPress) => void;
  /** The medallion beside the orders one: the profession list at once, without the ring. */
  readonly onProfession?: () => void;
  readonly onKickerDoubleClick?: () => void;
  /** The name the player typed and confirmed, trimmed; an empty one asks for the default name back. */
  readonly onRename?: (name: string) => void;
  readonly onClose: () => void;
}

/**
 * The bottom-right selection window: framed like the other windows, as tall as its content up to the summary
 * bar and never scrolled. Its owner fills `body` and says which element in it the renderer paints through:
 * the fill leaves a hole there, since the plane lies over the canvas.
 */
export interface SelectionPanel {
  readonly element: HTMLElement;
  readonly body: HTMLElement;
  /** The orders medallion, blank where the thing takes no orders. */
  readonly orders: HTMLElement;
  show(): void;
  hide(): void;
  isOpen(): boolean;
  updateHead(model: SelectionHeadModel): void;
  /** The frame the fill opens a hole under (its padding box), or null for none. */
  setHole(frame: HTMLElement | null): void;
  /** The content, the scale or the screen changed: the hole is measured again on the next read. */
  invalidate(): void;
  /**
   * Paint the panel once, out of sight, and hide it again after the frame: the browser compiles a
   * raster pipeline the first time a style combination is drawn, which this moves from the first
   * selection to map start (measured at hundreds of ms on the first settler click). A real `show`
   * during the frame keeps the panel.
   */
  warm(): void;
  /** The hole's client box, measured once per change; null while closed or holeless. */
  holeClientRect(): ClientRect | null;
  /** True when this client point is over the panel. */
  claims(clientX: number, clientY: number): boolean;
  /** Design px the content stands taller than the frame allows, so its bottom is cut (0 when it
   *  fits): the owner folds something. Reads the layout, so it is asked once per content change,
   *  never per tick. */
  overflow(): number;
  /** Once a frame after the paint: a shown tip follows its control (`TipLayer.refresh`). */
  refreshTip(): void;
  dispose(): void;
}

/** The change-profession medallion and a blank twin that goes before the close, so the heading stays
 *  centred while the medallion shows. */
function professionMedallion(onPress: () => void): {
  readonly button: HTMLButtonElement;
  readonly twin: HTMLElement;
} {
  const medallion = button('on-medallion on-selection__medallion', GLYPH.profession);
  medallion.addEventListener('click', () => {
    if (!isDisabled(medallion)) onPress();
  });
  return { button: medallion, twin: element('span', 'on-selection__medallion on-medallion--void') };
}

function paintOrder(medallion: HTMLElement, order: HeadOrder): void {
  setAttribute(medallion, 'aria-label', order.tooltip);
  setDisabled(medallion, order.refused !== undefined);
  setTip(medallion, order.refused ?? order.tooltip);
}

/** `chip` shows the tooltips of every control on the panel (`setTip`), after the tip layer's delay. */
export function createSelectionPanel(
  plane: HTMLElement,
  handlers: SelectionPanelHandlers,
  chip: TipChip,
): SelectionPanel {
  const root = element('aside', 'on-window on-selection');
  root.hidden = true;
  root.style.width = `${SELECTION_PANEL_W}px`;
  const fill = element('div', 'on-selection__fill');

  const prev = button('on-browse', GLYPH.back);
  const next = button('on-browse', GLYPH.next);
  const kickerText = element('span', '', '<span></span> <small></small>');
  const [kickerName, kickerCount] = [kickerText.children[0], kickerText.children[1]];
  if (kickerName === undefined || !(kickerCount instanceof HTMLElement)) throw new Error('selection: kicker');
  const kicker = element('p', 'on-kicker');
  kicker.append(prev, kickerText, next);
  prev.addEventListener('click', () => handlers.onBrowse?.(-1));
  next.addEventListener('click', () => handlers.onBrowse?.(1));
  kickerText.addEventListener('dblclick', () => handlers.onKickerDoubleClick?.());

  const title = element('h2', 'on-selection__title');
  const plainName = element('span', '');
  const renameButton = button('on-rename', `<span></span>${GLYPH.pen}`);
  const renameText = renameButton.firstElementChild;
  if (renameText === null) throw new Error('selection: rename');
  const field = element('input', 'on-rename-field');
  field.type = 'text';
  quietTextField(field);
  field.hidden = true;
  title.append(plainName, renameButton, field);
  const meta = element('div', 'on-selection__meta');

  const heading = element('div', 'on-selection__heading');
  heading.append(kicker, title, meta);
  // Gold, at the left where a new player looks first, so it must not read as one more chrome control.
  const orders = button('on-medallion on-medallion--gold on-selection__medallion', GLYPH.orders);
  orders.addEventListener('click', (event) => {
    if (!isDisabled(orders)) handlers.onOrders?.({ x: event.clientX, y: event.clientY });
  });
  const profession = handlers.onProfession === undefined ? null : professionMedallion(handlers.onProfession);
  const close = button('on-medallion on-selection__medallion', GLYPH.close);
  close.addEventListener('click', () => handlers.onClose());
  const head = element('header', 'on-window__head');
  head.append(orders);
  if (profession !== null) head.append(profession.button);
  head.append(heading);
  if (profession !== null) head.append(profession.twin);
  head.append(close);
  const body = element('div', 'on-selection__body');
  root.innerHTML = WINDOW_ORNAMENTS;
  root.prepend(fill);
  root.append(head, body);
  plane.append(root);
  const tips = attachTipLayer(root, chip);

  let editing = false;
  let currentName = '';
  const endRename = (commit: boolean): void => {
    if (!editing) return;
    editing = false;
    const name = field.value.trim();
    setHidden(field, true);
    setHidden(renameButton, false);
    if (commit && name !== currentName) handlers.onRename?.(name);
  };
  renameButton.addEventListener('click', () => {
    editing = true;
    field.value = currentName;
    setHidden(renameButton, true);
    setHidden(field, false);
    field.focus();
    field.select();
  });
  field.addEventListener('keydown', (event) => {
    // The field keeps its keys: Escape must not also clear the selection underneath.
    if (isFieldKey(event)) event.stopPropagation();
    if (event.key === 'Enter') endRename(true);
    else if (event.key === 'Escape') endRename(false);
  });
  field.addEventListener('blur', () => endRename(false));

  let holeFrame: HTMLElement | null = null;
  let hole: ClientRect | null = null;
  const underlay = createUnderlayCut(root);
  let dirty = true;
  const invalidate = (): void => {
    dirty = true;
  };
  window.addEventListener('resize', invalidate);
  // A fold opening, a late font or an icon shifting the content moves the bottom-anchored frame.
  const resizes = new ResizeObserver(invalidate);
  resizes.observe(root);
  let placed = '';
  /** Stand above the beam when it reaches under the panel, and stop under the summary bar. */
  const place = (): void => {
    const bottom = selectionBottomInset(planeSize(plane));
    const key = `${bottom}`;
    if (key === placed) return;
    placed = key;
    root.style.bottom = `${bottom}px`;
    root.style.maxHeight = `calc(100% - ${TOP_BAR_HEIGHT + SELECTION_TOP_GAP_PX + bottom}px)`;
  };
  // A new plane size can take the beam under the panel or away: placed from the plane's observer,
  // before the frame that resized the plane paints, and the hole measured again.
  const stopPlacing = onPlaneResize(plane, () => {
    place();
    invalidate();
  });
  const measure = (): ClientRect | null => {
    place();
    if (holeFrame === null || root.hidden) return null;
    return cutPortraitHole(fill, holeFrame, HOLE);
  };

  return {
    element: root,
    body,
    orders,
    show: () => {
      if (root.hidden) invalidate();
      root.classList.remove(WARM_CLASS);
      setHidden(root, false);
      place();
    },
    hide: () => {
      endRename(false);
      tips.hide();
      setHidden(root, true);
      underlay.cut([]);
    },
    isOpen: () => !root.hidden,
    updateHead(model): void {
      write(kickerName, model.kicker);
      const browse = model.browse;
      setHidden(prev, browse === null);
      setHidden(next, browse === null);
      setHidden(kickerCount, browse === null);
      // A head without a kicker (a building) keeps the line for its browse alone.
      setHidden(kicker, model.kicker === '' && browse === null);
      if (browse !== null) {
        write(kickerCount, `${browse.index} / ${browse.count}`);
        setTip(prev, browse.prevTooltip);
        setTip(next, browse.nextTooltip);
        setTip(kickerText, browse.kickerTooltip);
      } else setTip(kickerText, '');
      setAttribute(prev, 'aria-label', model.labels.prev);
      setAttribute(next, 'aria-label', model.labels.next);
      currentName = model.rename?.current ?? '';
      write(plainName, model.title);
      write(renameText, model.title);
      if (model.rename === null) endRename(false);
      setHidden(plainName, model.rename !== null);
      if (!editing) setHidden(renameButton, model.rename === null);
      if (model.rename !== null) {
        setTip(renameButton, model.rename.tooltip);
        // Named by what they do: the button's own text is only the name it would change.
        setAttribute(renameButton, 'aria-label', model.rename.tooltip);
        setAttribute(field, 'aria-label', model.rename.tooltip);
        if (field.maxLength !== model.rename.maxLength) field.maxLength = model.rename.maxLength;
      }
      setHidden(meta, model.meta === null);
      write(meta, model.meta ?? '');
      // Blank, not gone: the heading stays centred between two medallion widths.
      setClass(orders, 'on-medallion--void', model.orders === null);
      if (model.orders !== null) paintOrder(orders, model.orders);
      if (profession !== null) {
        const shown = model.profession ?? null;
        setHidden(profession.button, shown === null);
        setHidden(profession.twin, shown === null);
        if (shown !== null) paintOrder(profession.button, shown);
      }
      setAttribute(close, 'aria-label', model.labels.close);
      setTip(close, model.labels.close);
      setAttribute(root, 'aria-label', model.title);
      invalidate();
    },
    setHole(frame): void {
      if (frame === holeFrame) return;
      holeFrame = frame;
      if (frame === null) closePortraitHole(fill, HOLE);
      invalidate();
    },
    invalidate,
    warm(): void {
      root.classList.add(WARM_CLASS);
      setHidden(root, false);
      place();
      invalidate();
      measure();
      // Two frames: the first commits the style, the second rasters it.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!root.classList.contains(WARM_CLASS)) return;
          root.classList.remove(WARM_CLASS);
          setHidden(root, true);
        }),
      );
    },
    holeClientRect(): ClientRect | null {
      if (root.hidden) return null;
      if (dirty) {
        hole = measure();
        underlay.cut(hole === null ? [] : [hole]);
        dirty = false;
      }
      return hole;
    },
    claims(clientX, clientY): boolean {
      if (root.hidden) return false;
      const hit = document.elementFromPoint(clientX, clientY);
      return hit !== null && root.contains(hit);
    },
    overflow: () => Math.max(0, body.scrollHeight - body.clientHeight),
    refreshTip: () => tips.refresh(),
    dispose(): void {
      tips.dispose();
      underlay.dispose();
      window.removeEventListener('resize', invalidate);
      resizes.disconnect();
      stopPlacing();
      root.remove();
    },
  };
}
