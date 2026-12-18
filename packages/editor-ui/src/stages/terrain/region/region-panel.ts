import { type ClipboardEntry, isResampled, type RegionTurn } from '@open-northland/editor/terrain';
import { formatMessage } from '@open-northland/i18n';
import type { CellBox } from '@open-northland/render/data';
import { button, element, setDisabled, setTip, write } from '@open-northland/ui/parts/dom';
import { noteLine } from '../../../controls/note.js';
import { switchRow } from '../../../controls/tool-card/rows.js';
import { type EditorMessages, joinSentences } from '../../../i18n/index.js';
import { KEY_NAMES } from './keys.js';
import type { RegionMode } from './region-tool.js';

/** The key of „Razem z obiektami”, which finds the switch again. */
const WITH_OBJECTS_KEY = 'region.withObjects';
/** The key of „Bez tła”. */
const WITHOUT_BACKGROUND_KEY = 'region.withoutBackground';

export interface RegionPanelDeps {
  readonly words: EditorMessages['terrain'];
  readonly shell: EditorMessages['shell'];
  /** The open map's id, which tells a region copied on another map. */
  readonly mapId: () => string;
  /** The tool's actions, which the panel's buttons run. */
  readonly copy: () => void;
  readonly cut: () => void;
  readonly paste: () => void;
  readonly startMove: () => void;
  readonly deselect: () => void;
  readonly turn: (how: RegionTurn) => void;
  /** „Razem z obiektami” was switched. */
  readonly withObjects: (on: boolean) => void;
  /** „Bez tła” was switched. */
  readonly withoutBackground: (on: boolean) => void;
}

/** Where the tool stands, as its panel shows it. */
export interface RegionPanelState {
  readonly mode: RegionMode;
  /** The cells a drag covers, else the selection's. */
  readonly box: CellBox | null;
  readonly selection: CellBox | null;
  /** What the clipboard holds. */
  readonly held: ClipboardEntry | null;
  /** What a turn lays out: the region a move carries, else the clipboard's. */
  readonly turning: ClipboardEntry | null;
  readonly withObjects: boolean;
  readonly withoutBackground: boolean;
  /** Whether what a paste would put down has a background to leave out; null with nothing to paste. */
  readonly hasBackground: boolean | null;
}

/** The panel of „Zaznacz”: what it does now, its actions, the layout of the copy and „Razem z
 *  obiektami”. */
export interface RegionPanel {
  readonly element: HTMLElement;
  show(state: RegionPanelState): void;
}

export function createRegionPanel(deps: RegionPanelDeps): RegionPanel {
  const words = deps.words.region;
  const panel = element('div', 'editor-terrain__section editor-region');
  const state = element('p', 'editor-note');
  const actionButton = (label: string, tip: string, key: string, run: () => void) => {
    const control = button('on-button');
    write(control, label);
    control.addEventListener('click', run);
    return { control, tip: formatMessage(deps.words.toolTip, { tip, key }) };
  };
  const actions = {
    copy: actionButton(words.copy, words.copyTip, KEY_NAMES.copy, () => deps.copy()),
    cut: actionButton(words.cut, words.cutTip, KEY_NAMES.cut, () => deps.cut()),
    paste: actionButton(words.paste, words.pasteTip, KEY_NAMES.paste, () => deps.paste()),
    move: actionButton(words.move, words.moveTip, KEY_NAMES.move, () => deps.startMove()),
    deselect: actionButton(words.deselect, words.deselectTip, KEY_NAMES.deselect, () => deps.deselect()),
  };
  const turns = {
    mirrorX: actionButton(words.mirrorX, words.mirrorXTip, KEY_NAMES.mirrorX, () => deps.turn('mirrorX')),
    mirrorY: actionButton(words.mirrorY, words.mirrorYTip, KEY_NAMES.mirrorY, () => deps.turn('mirrorY')),
    halfTurn: actionButton(words.halfTurn, words.halfTurnTip, KEY_NAMES.halfTurn, () =>
      deps.turn('halfTurn'),
    ),
    quarterTurn: actionButton(words.quarterTurn, words.quarterTurnTip, KEY_NAMES.quarterTurn, () =>
      deps.turn('quarterTurn'),
    ),
  };
  const actionRow = element('div', 'editor-region__actions');
  actionRow.append(...Object.values(actions).map(({ control }) => control));
  const layoutLabel = element('h4', 'editor-terrain__label');
  write(layoutLabel, words.layout);
  const turnRow = element('div', 'editor-region__actions');
  turnRow.append(...Object.values(turns).map(({ control }) => control));
  const copied = element('p', 'editor-note');
  const objects = switchRow(
    words.withObjects,
    formatMessage(deps.words.toolTip, { tip: words.withObjectsTip, key: 'Enter' }),
    WITH_OBJECTS_KEY,
    deps.withObjects,
  );
  const background = switchRow(
    words.withoutBackground,
    formatMessage(deps.words.toolTip, { tip: words.withoutBackgroundTip, key: 'Enter' }),
    WITHOUT_BACKGROUND_KEY,
    deps.withoutBackground,
  );
  const stays = noteLine(words.stays);
  panel.append(state, actionRow, layoutLabel, turnRow, copied, objects.row, background.row, stays);

  const sizeOf = (box: CellBox) => ({
    columns: box.maxCol - box.minCol + 1,
    rows: box.maxRow - box.minRow + 1,
  });
  /** What the clipboard holds: its size and layout, the map it came from when that is another one,
   *  whose its units are here then, and what a quarter turn did to it. */
  const copiedText = (held: ClipboardEntry): string => {
    const otherMap = held.source.mapId !== deps.mapId();
    const size = { columns: held.region.columns, rows: held.region.rows, layout: words.layouts[held.layout] };
    return joinSentences(deps.shell, [
      held.source.fragment === true
        ? formatMessage(words.copiedFragment, { ...size, name: held.source.title })
        : otherMap
          ? formatMessage(words.copiedFrom, { ...size, map: held.source.title })
          : formatMessage(words.copied, size),
      ...(otherMap && held.region.units.length > 0 ? [words.seatsByNumber] : []),
      ...(isResampled(held.layout) ? [words.resampled, ...brokenText(held)] : []),
    ]);
  };
  /** Which of the region's roads and walls a quarter turn breaks into more pieces, with the counts. */
  const brokenText = ({ quarter }: ClipboardEntry): string[] => {
    if (quarter === null) return [];
    const parts = (['walls', 'roads'] as const).flatMap((line) =>
      quarter.after[line] > quarter.before[line]
        ? [
            formatMessage(words.brokenParts[line], {
              before: quarter.before[line],
              after: quarter.after[line],
            }),
          ]
        : [],
    );
    return parts.length === 0
      ? []
      : [formatMessage(words.brokenLines, { list: parts.join(deps.shell.listJoiner) })];
  };

  return {
    element: panel,
    show({ mode, box, selection, held, turning, withObjects, withoutBackground, hasBackground }) {
      write(
        state,
        mode === 'paste'
          ? words.pasting
          : mode === 'move'
            ? words.moving
            : box === null
              ? words.idle
              : formatMessage(words.selected, sizeOf(box)),
      );
      for (const [name, { control, tip }] of Object.entries(actions)) {
        const needsSelection = name !== 'paste';
        const waits = needsSelection ? selection === null : held === null;
        setDisabled(control, waits);
        setTip(control, waits ? (needsSelection ? words.needsSelection : words.needsCopy) : tip);
      }
      // Without objects a cut would take nothing off: the ground has no empty state.
      if (selection !== null && !withObjects) {
        setDisabled(actions.cut.control, true);
        setTip(actions.cut.control, words.cutNeedsObjects);
      }
      for (const { control, tip } of Object.values(turns)) {
        setDisabled(control, turning === null);
        setTip(control, turning === null ? words.needsCopy : tip);
      }
      actions.paste.control.setAttribute('aria-pressed', String(mode === 'paste'));
      write(copied, held === null ? words.nothingCopied : copiedText(held));
      objects.control.update(withObjects, true);
      background.control.update(withoutBackground, true);
      background.hint(withoutBackground && hasBackground === false ? words.noBackground : null);
    },
  };
}
