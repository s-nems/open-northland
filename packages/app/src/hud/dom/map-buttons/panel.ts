import type { UiCue } from '@open-northland/audio';
import { BUTTON_ICONS } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { slipColumn } from '@open-northland/ui/layout/slip-column';
import { buttonIconMarkup } from '@open-northland/ui/parts/button-icon';
import {
  escapeHtml,
  isDisabled,
  setClass,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import { formatCountdown } from '@open-northland/world/game/map/countdown';
import { type MapButtonRow, takesPress } from './rows.js';

const FOLD =
  '<svg viewBox="0 0 20 20" class="on-book__ico on-slip__fold"><path d="M5 12.5l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The look of a button held down, and how long a key's press wears it, in ms. */
const PRESSED = 'on-act--pressed';
const PRESS_SHOWN_MS = 160;
const NO_CONTROLS: readonly HTMLElement[] = [];

export interface MapButtonsPanelDeps {
  readonly plane: HTMLElement;
  /** The key of a shortcut slot as the player bound it; null when unbound. */
  readonly keyLabel: (slot: number) => string | null;
  readonly onPress: (row: MapButtonRow) => void;
  readonly cue: (cue: UiCue) => void;
}

/**
 * The map's buttons in the slip column: a sheet listing every button the seat holds behind its tab
 * beside the goals'; while that sheet is shut the pinned ones stand as one row of pictures under the top
 * bar, left of the column, since the open sheet lists them already. A wait or a lock changes a control in
 * place, so a press in flight never loses its target to a repaint.
 */
export interface MapButtonsPanel {
  /** Once a frame; an unchanged list touches nothing. `enabled` false greys every button of a viewer
   *  who gives no orders and names no key. */
  update(rows: readonly MapButtonRow[], enabled: boolean): void;
  /** Open the sheet, as a button the seat did not hold before asks for. */
  reveal(): void;
  /** Show the keys as the player bound them now. */
  showKeys(): void;
  /** Show button `button` pressed for a moment, as a press by its key gives the pointer's no look. */
  flash(button: number): void;
  dispose(): void;
}

export function createMapButtonsPanel(deps: MapButtonsPanelDeps): MapButtonsPanel {
  const copy = messages().hud.mapButtons;
  const dock = document.createElement('div');
  dock.className = 'on-acts';
  dock.hidden = true;
  const column = slipColumn(deps.plane);
  column.element.append(dock);
  const chip = createTooltip();
  const tips = attachTipLayer(dock, chip);
  /** Folded while another slip's sheet is open in the column, or none is. */
  let folded = false;
  let rows: readonly MapButtonRow[] = [];
  let enabled = true;
  /** What the standing markup was built for: the buttons, their words and keys, and the fold. */
  let builtKey = '';
  /** The standing markup's controls by button: its row in the sheet and its shortcut. */
  let controls = new Map<number, HTMLElement[]>();

  const iconMarkup = (row: MapButtonRow): string =>
    buttonIconMarkup(BUTTON_ICONS.indexOf(row.icon), 'on-act__icon');
  /** The key that presses `row`; null where none does, or the viewer gives no orders. */
  const keyOf = (row: MapButtonRow): string | null =>
    !enabled || row.slot === null ? null : deps.keyLabel(row.slot);
  const keyMarkup = (row: MapButtonRow): string => {
    const key = keyOf(row);
    return key === null ? '' : `<kbd class="on-key">${escapeHtml(key)}</kbd>`;
  };

  const costText = (row: MapButtonRow): string =>
    row.cost.map((each) => `${each.amount} ${each.good}`).join(', ');
  const costMarkup = (row: MapButtonRow): string =>
    row.cost.length === 0 ? '' : `<span class="on-act__cost">${escapeHtml(costText(row))}</span>`;

  const markup = (): string => {
    const tab = `<button type="button" class="on-slip__tab${folded ? '' : ' on-slip__tab--open'}" data-fold aria-expanded="${!folded}" aria-label="${escapeHtml(folded ? copy.open : copy.fold)}">
      <span class="on-slip__label">${escapeHtml(copy.tab)}</span><span class="on-tab__count">${rows.length}</span>${FOLD}</button>`;
    const pins = rows
      .filter((row) => row.slot !== null)
      .map(
        (row) =>
          `<button type="button" class="on-act on-act--pin" data-button="${row.button}" data-pin aria-label="${escapeHtml(row.caption)}">${iconMarkup(row)}<span class="on-act__wait"></span></button>`,
      )
      .join('');
    const shortcuts = pins === '' ? '' : `<div class="on-acts__pins">${pins}</div>`;
    if (folded) return tab + shortcuts;
    const items = rows
      .map(
        (row) =>
          `<li><button type="button" class="on-act" data-button="${row.button}">${iconMarkup(row)}<span class="on-act__caption">${escapeHtml(row.caption)}${costMarkup(row)}</span><span class="on-act__wait"></span>${keyMarkup(row)}</button></li>`,
      )
      .join('');
    return `<aside class="on-acts__sheet" aria-label="${escapeHtml(copy.label)}"><ul class="on-acts__list">${items}</ul></aside>${tab}`;
  };

  /** A control's hover text: its name where the control shows only a picture, the map's longer text,
   *  why it refuses a press now, and its key. */
  const tipOf = (row: MapButtonRow, pin: boolean): string => {
    const key = keyOf(row);
    return [
      pin ? row.caption : '',
      row.hint ?? '',
      row.locked ? (row.lockReason ?? copy.locked) : '',
      row.cost.length === 0 ? '' : formatMessage(copy.cost, { cost: costText(row) }),
      row.payable
        ? ''
        : formatMessage(copy.short, {
            have: row.cost.map((each) => `${each.onHand} ${each.good}`).join(', '),
          }),
      !row.locked && row.waitSeconds > 0
        ? formatMessage(copy.wait, { time: formatCountdown(row.waitSeconds) })
        : '',
      key === null ? '' : formatMessage(copy.key, { key }),
    ]
      .filter((line) => line !== '')
      .join('\n');
  };

  const structureKey = (): string =>
    `${folded}|${rows.map((row) => `${row.button}:${row.icon}:${row.caption}:${costText(row)}:${keyOf(row) ?? ''}`).join('\n')}`;

  const collectControls = (): void => {
    controls = new Map();
    for (const control of dock.querySelectorAll<HTMLElement>('[data-button]')) {
      const button = Number(control.dataset.button);
      const held = controls.get(button);
      if (held === undefined) controls.set(button, [control]);
      else held.push(control);
    }
  };

  const paint = (): void => {
    const hidden = rows.length === 0;
    if (setHidden(dock, hidden) && hidden) tips.hide();
    column.present('actions', !hidden);
    if (hidden) return;
    folded = column.open() !== 'actions';
    const key = structureKey();
    if (key !== builtKey) {
      builtKey = key;
      const refocus =
        dock.contains(dock.ownerDocument.activeElement) &&
        dock.ownerDocument.activeElement?.closest('[data-fold]') !== null;
      dock.innerHTML = markup();
      collectControls();
      if (refocus) dock.querySelector<HTMLElement>('[data-fold]')?.focus({ preventScroll: true });
    }
    for (const row of rows) {
      for (const control of controls.get(row.button) ?? NO_CONTROLS) {
        setDisabled(control, !enabled || !takesPress(row));
        setClass(control, 'on-act--short', !row.payable);
        setTip(control, tipOf(row, control.dataset.pin !== undefined));
        const wait = control.querySelector('.on-act__wait');
        if (wait !== null)
          write(wait, !row.locked && row.waitSeconds > 0 ? formatCountdown(row.waitSeconds) : '');
      }
    }
    tips.refresh();
  };

  dock.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target === null) return;
    if (target.closest('[data-fold]') !== null) {
      deps.cue('confirm');
      column.toggle('actions');
      paint();
      return;
    }
    const control = target.closest<HTMLElement>('[data-button]');
    if (control === null) return;
    const row = rows.find((each) => String(each.button) === control.dataset.button);
    if (row === undefined || isDisabled(control)) deps.cue('fail');
    else deps.onPress(row);
  });

  column.onChange('actions', paint);

  return {
    update(next, nextEnabled) {
      if (next === rows && nextEnabled === enabled) return;
      rows = next;
      enabled = nextEnabled;
      paint();
    },
    reveal() {
      column.show('actions');
      paint();
    },
    showKeys() {
      builtKey = '';
      paint();
    },
    flash(button) {
      for (const control of controls.get(button) ?? NO_CONTROLS) {
        control.classList.add(PRESSED);
        setTimeout(() => control.classList.remove(PRESSED), PRESS_SHOWN_MS);
      }
    },
    dispose() {
      tips.dispose();
      chip.destroy();
      column.present('actions', false);
      dock.remove();
    },
  };
}
