import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  beginFill,
  type FillRefusal,
  fillCount,
  fillRefusal,
  type GroundRules,
  type SelectionFill,
  strandedUnits,
} from '@open-northland/editor/terrain';
import type { CellBox } from '@open-northland/render/data';
import { button, element, setDisabled, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, formatNumber, messages, pluralForm } from '../../../../../i18n/index.js';
import { type AskingDialog, openEditorDialog } from '../../../shell/dialog.js';
import type { GroundSwatch } from '../../../view/ground-swatches.js';
import { groundName } from '../options.js';
import { type FillChoices, groundForm, heightForm } from './fill-forms.js';
import { writeFill } from './fill-run.js';

/** A dialog's width in design px. An editor design value. */
const DIALOG_WIDTH = 520;
const ENTER_KEY = 'Enter';

export interface RegionFillsDeps {
  readonly words: EditorMessages['terrain'];
  readonly shell: EditorMessages['shell'];
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the fills write. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly rules: GroundRules;
  readonly swatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  readonly choices: FillChoices;
  /** The selected cells, or null. */
  readonly selection: () => CellBox | null;
  readonly scale: () => number;
  /** A dialog of the fills opened or closed: the tool keeps its keys and the map still meanwhile. */
  readonly asking: (open: boolean) => void;
  /** Holds the editor still, or lets it go: no key of the shell, save or switch while a fill is
   *  written band by band. */
  readonly hold: (held: boolean) => void;
  /** Hands the keyboard to the stage's panel. */
  readonly home: () => void;
  readonly say: (text: string) => void;
  readonly quiet: () => void;
}

export interface RegionFills {
  readonly element: HTMLElement;
  /** The selection changed: the buttons that need one follow. */
  update(): void;
  /** Takes back a fill still being written and closes its dialog. */
  dispose(): void;
}

type FillKind = SelectionFill['kind'];

/**
 * „Wypełnij podłożem…”, „Zamień podłoże…” and „Ustaw wysokość…” under the layout buttons of
 * „Zaznacz” (UI.md "Teren"). Each asks in a dialog what to write, says how many cells change or why
 * nothing would, and writes it as one undo step under „Chroń ręcznie poprawione pola”. The first and
 * the third wait for a selection; „Zamień podłoże…” without one offers the whole map. A dialog closes
 * on any change of the map, which its count would no longer tell.
 */
export function createRegionFills(deps: RegionFillsDeps): RegionFills {
  const { words, model, scope, choices } = deps;
  const own = words.fill;
  const root = element('div', 'editor-region__fills');
  const label = element('h4', 'editor-terrain__label');
  write(label, own.heading);
  const row = element('div', 'editor-region__actions');
  const tips: Readonly<Record<FillKind, string>> = {
    ground: own.groundTip,
    replace: own.replaceTip,
    height: own.heightTip,
  };
  const buttons = (['ground', 'replace', 'height'] as const).map((kind) => {
    const control = button('on-button');
    control.dataset.fill = kind;
    write(control, own.open[kind]);
    control.addEventListener('click', () => open(kind));
    return { kind, control };
  });
  row.append(...buttons.map(({ control }) => control));
  root.append(label, row);
  let swatches: ReadonlyMap<string, GroundSwatch> = new Map();
  void deps.swatches.then((read) => {
    swatches = read;
  });
  /** Ends the fill being written, taking it back. */
  let stopRun: (() => void) | null = null;
  /** Whether a fill being written holds the editor. */
  let held = false;

  const update = (): void => {
    const selected = deps.selection() !== null;
    for (const { kind, control } of buttons) {
      const waits = kind !== 'replace' && !selected;
      setDisabled(control, waits);
      setTip(control, waits ? words.region.needsSelection : tips[kind]);
    }
  };

  const counted = (count: number): string =>
    formatMessage(pluralForm(count, own.changes, bcp47Tag()), { count: formatNumber(count) });
  const refusalText = (refused: FillRefusal, kind: FillKind): string =>
    refused === 'names' ? words.region.refusals.names : own.nothing[kind];
  const areaText = (box: CellBox | null): string => {
    const { width, height } = scope.terrain;
    return box === null
      ? formatMessage(own.wholeMap, { width, height })
      : formatMessage(own.selection, {
          columns: box.maxCol - box.minCol + 1,
          rows: box.maxRow - box.minRow + 1,
        });
  };
  /** A dialog's title: a replace without a selection says it reaches the whole map. */
  const titleOf = (kind: FillKind, box: CellBox | null): string =>
    kind === 'replace' && box === null ? own.titles.replaceWholeMap : own.titles[kind];
  const stepOf = (fill: SelectionFill): CatalogueText => {
    switch (fill.kind) {
      case 'ground':
        return { key: 'terrain.steps.fillGround', params: { ground: groundName(words, fill.material) } };
      case 'replace':
        return {
          key: 'terrain.steps.replaceGround',
          params: { from: groundName(words, fill.from), to: groundName(words, fill.to) },
        };
      case 'height':
        return { key: 'terrain.steps.fillHeight', params: { height: fill.height } };
    }
  };

  /** Writes `fill` over `box`, a band a frame under a dialog of its own when it is large. */
  const run = (box: CellBox | null, fill: SelectionFill, protect: boolean): void => {
    const begun = beginFill(
      model,
      deps.history,
      scope.subMap,
      deps.rules,
      box,
      fill,
      { protectHandPicked: protect },
      stepOf(fill),
    );
    if ('refused' in begun) {
      deps.say(refusalText(begun.refused, fill.kind));
      return;
    }
    deps.quiet();
    deps.asking(true);
    stopRun = writeFill(begun, {
      words: own,
      title: titleOf(fill.kind, box),
      scale: deps.scale(),
      nextFrame: (step) => requestAnimationFrame(step),
      began: () => {
        held = true;
        deps.hold(true);
      },
      ended(end) {
        stopRun = null;
        deps.asking(false);
        // The dialog gave the keyboard back to a control the hold or a closed dialog took away.
        if (held) {
          held = false;
          deps.hold(false);
          deps.home();
        }
        if (end !== 'written') deps.say(end === 'failed' ? own.failed : own.cancelled);
      },
    });
  };

  /** Opens the dialog of `kind` over the selection as it stands. */
  function open(kind: FillKind): void {
    const box = deps.selection();
    if (kind !== 'replace' && box === null) {
      deps.say(words.region.needsSelection);
      return;
    }
    deps.quiet();
    let protect = choices.protect();
    const formDeps = { words, terrain: scope.terrain, choices, swatches };
    const form = kind === 'height' ? heightForm(formDeps) : groundForm(formDeps, kind, box);
    const dialog: AskingDialog = openEditorDialog({
      title: titleOf(kind, box),
      subtitle: areaText(box),
      width: DIALOG_WIDTH,
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      closed: () => {
        stopListening();
        deps.asking(false);
      },
      actions: {
        cancel: own.cancel,
        primary: {
          label: own.confirm[kind],
          run: () => {
            choices.choose({ ...form.chosen(), protect });
            run(box, form.fill(), protect);
          },
        },
      },
    });
    deps.asking(true);
    const stopListening = model.listen(() => dialog.close());
    const line = element('p', 'editor-fill__count');
    line.setAttribute('role', 'status');
    const stranded = element('p', 'editor-fill__stranded');
    const protectSwitch = createSwitch(
      words.protect,
      formatMessage(words.toolTip, { tip: own.protectTip, key: ENTER_KEY }),
      (next) => {
        protect = next;
        protectSwitch.update(protect, true);
      },
    );
    protectSwitch.update(protect, true);
    const protectRow = element('div', 'editor-terrain__row');
    const protectLabel = element('span', '');
    write(protectLabel, words.protect);
    protectRow.append(protectLabel, protectSwitch.element);
    const settle = (): void => {
      const fill = form.fill();
      const refused = fillRefusal(scope.terrain, deps.rules, box, fill);
      write(
        line,
        refused === null ? counted(fillCount(scope.terrain, box, fill)) : refusalText(refused, kind),
      );
      line.classList.toggle('editor-fill__count--refused', refused !== null);
      setDisabled(dialog.primary, refused !== null);
      setTip(dialog.primary, refused === null ? '' : refusalText(refused, kind));
      // Units the fill takes the land from stay where they stand; the main map's check lists them.
      const count = refused === null ? strandedUnits(scope, deps.rules, box, fill) : 0;
      const tag = bcp47Tag();
      const lines = [
        formatMessage(pluralForm(count, own.stranded, tag), { count: formatNumber(count) }),
        ...(scope.subMap === null ? [pluralForm(count, own.strandedChecked, tag)] : []),
      ];
      write(stranded, joinSentences(deps.shell, lines));
      setHidden(stranded, count === 0);
    };
    form.mount(dialog, settle);
    dialog.body.append(line, stranded, protectRow);
    settle();
  }

  update();
  return {
    element: root,
    update,
    dispose() {
      stopRun?.();
    },
  };
}
