import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  beginFill,
  type FillRefusal,
  fillCount,
  fillRefusal,
  type GroundRules,
  groundCounts,
  HEIGHT_RANGE,
  type SelectionFill,
} from '@open-northland/editor/terrain';
import type { CellBox } from '@open-northland/render/data';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { createNumberField } from '../../../controls/number-field.js';
import { createSlider } from '../../../controls/slider.js';
import { type AskingDialog, openEditorDialog } from '../../../shell/dialog.js';
import { lineWalk } from '../../../shell/keys.js';
import type { GroundSwatch } from '../../../view/ground-swatches.js';
import { groundName } from '../options.js';
import { createGroundPalette } from '../palette.js';
import { writeFill } from './fill-run.js';

/** A dialog's width in design px. An editor design value. */
const DIALOG_WIDTH = 520;
const ENTER_KEY = 'Enter';

/** What the fills read of the stage and keep for it: the ground, the height and „Chroń ręcznie
 *  poprawione pola” are the stage's own options. */
export interface FillChoices {
  /** The grounds the palette offers, in its order. */
  readonly grounds: readonly string[];
  /** The grounds painted with last, which the palette lists first. */
  readonly recent: () => readonly string[];
  readonly ground: () => string;
  readonly height: () => number;
  readonly protect: () => boolean;
  readonly choose: (next: {
    readonly ground?: string;
    readonly height?: number;
    readonly protect?: boolean;
  }) => void;
}

export interface RegionFillsDeps {
  readonly words: EditorMessages['terrain'];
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

  const update = (): void => {
    const selected = deps.selection() !== null;
    for (const { kind, control } of buttons) {
      const waits = kind !== 'replace' && !selected;
      setDisabled(control, waits);
      setTip(control, waits ? words.region.needsSelection : tips[kind]);
    }
  };

  const counted = (count: number): string =>
    formatMessage(pluralForm(count, own.changes, bcp47Tag()), { count });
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
      title: own.titles[fill.kind],
      scale: deps.scale(),
      nextFrame: (step) => requestAnimationFrame(step),
      ended(written) {
        stopRun = null;
        deps.asking(false);
        if (!written) deps.say(own.cancelled);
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
    const form = kind === 'height' ? heightForm() : groundForm(kind, box);
    const dialog: AskingDialog = openEditorDialog({
      title: own.titles[kind],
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
    const protectSwitch = createSwitch(
      words.protect,
      formatMessage(words.toolTip, { tip: words.protectTip, key: ENTER_KEY }),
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
    };
    form.mount(dialog, settle);
    dialog.body.append(line, protectRow);
    settle();
  }

  /** The form of „Wypełnij podłożem…” or „Zamień podłoże…”: the palette of the ground written, and for
   *  a replace the grounds the area holds, each with its count, to choose the one replaced. */
  function groundForm(kind: 'ground' | 'replace', box: CellBox | null) {
    let to = choices.ground();
    const held = [...groundCounts(scope.terrain, box)].sort(([, a], [, b]) => b - a);
    let from = held[0]?.[0] ?? '';
    let settled = (): void => {};
    let shownIn: AskingDialog | null = null;
    const palette = createGroundPalette(words, choices.grounds, {
      pick(ground) {
        to = ground;
        palette.show(to, choices.recent());
        settled();
      },
      waterTool: null,
      // Esc in the empty search leaves it for the dialog, whose next Esc closes it.
      leave: () => shownIn?.window.focus(),
    });
    palette.setSwatches(swatches);
    palette.show(to, choices.recent());
    palette.element.classList.add('editor-fill__palette');
    return {
      fill: (): SelectionFill => (kind === 'ground' ? { kind, material: to } : { kind, from, to }),
      chosen: () => ({ ground: to }),
      mount(dialog: AskingDialog, settle: () => void): void {
        settled = settle;
        shownIn = dialog;
        const edge = element('p', 'editor-note');
        write(edge, own.edge);
        if (kind === 'ground') {
          dialog.body.append(palette.element, edge);
          return;
        }
        const fromLabel = element('h3', 'editor-terrain__label');
        write(fromLabel, own.from);
        const toLabel = element('h3', 'editor-terrain__label');
        write(toLabel, own.to);
        const firsts = fromList(
          held,
          () => from,
          (next) => {
            from = next;
            settled();
          },
        );
        dialog.body.append(fromLabel, firsts, toLabel, palette.element);
      },
    };
  }

  /** The grounds `held` names, each with its count, one tab stop walked with the arrows; `chosen` lit. */
  function fromList(
    held: readonly (readonly [string, number])[],
    chosen: () => string,
    pick: (ground: string) => void,
  ): HTMLElement {
    const list = element('div', 'editor-fill__from');
    list.setAttribute('role', 'radiogroup');
    list.setAttribute('aria-label', own.from);
    const choicesShown = held.map(([ground, count]) => {
      const choice = button('editor-fill__ground');
      choice.setAttribute('role', 'radio');
      choice.dataset.ground = ground;
      const name = groundName(words, ground);
      write(choice, formatMessage(own.held, { ground: name, count }));
      setTip(choice, formatMessage(words.palette.swatchTip, { ground: name, material: ground }));
      choice.addEventListener('click', () => {
        pick(ground);
        light();
      });
      return choice;
    });
    const light = (): void => {
      for (const choice of choicesShown) {
        const on = choice.dataset.ground === chosen();
        setAttribute(choice, 'aria-checked', String(on));
        choice.tabIndex = on ? 0 : -1;
      }
    };
    list.addEventListener('keydown', (event) => {
      const at = choicesShown.findIndex((choice) => choice === event.target);
      const next = at < 0 ? null : lineWalk(event.key, at, choicesShown.length);
      const target = next === null ? undefined : choicesShown[next];
      if (target === undefined) return;
      event.preventDefault();
      target.click();
      target.focus();
    });
    list.append(...choicesShown);
    light();
    return list;
  }

  /** The form of „Ustaw wysokość…”: the height on a slider with its exact number beside it. */
  function heightForm() {
    let height = choices.height();
    let settled = (): void => {};
    const range = { min: HEIGHT_RANGE.least, max: HEIGHT_RANGE.most };
    const tip = formatMessage(own.heightRange, range);
    const take = (value: number): void => {
      height = value;
      slider.show(height);
      exact.show(height);
      settled();
    };
    const slider = createSlider(words.height, tip, { ...HEIGHT_RANGE, step: 1 }, take);
    const exact = createNumberField(
      words.heightExact,
      tip,
      HEIGHT_RANGE,
      formatMessage(words.heightRefused, range),
      take,
    );
    slider.show(height);
    exact.show(height);
    return {
      fill: (): SelectionFill => ({ kind: 'height', height }),
      chosen: () => ({ height }),
      mount(dialog: AskingDialog, settle: () => void): void {
        settled = settle;
        const line = element('div', 'editor-terrain__height');
        line.append(slider.element, exact.input);
        const water = element('p', 'editor-note');
        write(water, own.water);
        dialog.body.append(line, exact.note, water);
      },
    };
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
