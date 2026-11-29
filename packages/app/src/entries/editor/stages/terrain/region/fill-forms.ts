import type { EditorTerrain } from '@open-northland/editor/model';
import { groundCounts, HEIGHT_RANGE, type SelectionFill } from '@open-northland/editor/terrain';
import type { CellBox } from '@open-northland/render/data';
import { button, element, setAttribute, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, formatNumber } from '../../../../../i18n/index.js';
import { createNumberField } from '../../../controls/number-field.js';
import { createSlider } from '../../../controls/slider.js';
import type { AskingDialog } from '../../../shell/dialog.js';
import { lineWalk, rowWalk } from '../../../shell/keys.js';
import type { GroundSwatch } from '../../../view/ground-swatches.js';
import { groundName } from '../options.js';
import { createGroundPalette } from '../palette.js';

/** What the fills read of the stage and keep for it: the ground, the height and „Chroń ręcznie
 *  poprawione pola” are the stage's own options. */
export interface FillChoices {
  /** The grounds the palette offers, in its order. */
  readonly grounds: readonly string[];
  /** What the game does with a ground, in words. */
  readonly play: (ground: string) => string;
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

/** What a form of a fill reads. */
export interface FillFormDeps {
  readonly words: EditorMessages['terrain'];
  readonly terrain: EditorTerrain;
  readonly choices: FillChoices;
  readonly swatches: ReadonlyMap<string, GroundSwatch>;
}

/** The controls of a fill's dialog above its count line. */
export interface FillForm {
  /** The fill the controls hold now. */
  fill(): SelectionFill;
  /** What the stage keeps of them once the fill runs. */
  chosen(): { readonly ground?: string; readonly height?: number };
  /** Puts the controls into `dialog`; `settle` runs on each change of them. */
  mount(dialog: AskingDialog, settle: () => void): void;
}

/** The form of „Wypełnij podłożem…” or „Zamień podłoże…”: the palette of the ground written, and for
 *  a replace the grounds the area holds, each with its count, the most common first, to choose the one
 *  replaced. */
export function groundForm(
  { words, terrain, choices, swatches }: FillFormDeps,
  kind: 'ground' | 'replace',
  box: CellBox | null,
): FillForm {
  const own = words.fill;
  let to = choices.ground();
  const held = [...groundCounts(terrain, box)].sort(([, a], [, b]) => b - a);
  let from = held[0]?.[0] ?? '';
  let settled = (): void => {};
  let shownIn: AskingDialog | null = null;
  const palette = createGroundPalette(words, choices.grounds, {
    pick(ground) {
      to = ground;
      palette.show(to, choices.recent());
      settled();
    },
    play: choices.play,
    waterTool: null,
    // Esc in the empty search leaves it for the dialog, whose next Esc closes it.
    leave: () => shownIn?.window.focus(),
  });
  palette.setSwatches(swatches);
  palette.show(to, choices.recent());
  palette.element.classList.add('editor-fill__palette');
  return {
    fill: () => (kind === 'ground' ? { kind, material: to } : { kind, from, to }),
    chosen: () => ({ ground: to }),
    mount(dialog, settle) {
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
      const firsts = groundList(
        words,
        held,
        () => from,
        (next) => {
          from = next;
          settled();
        },
      );
      // Only a selection has an edge whose triangles may keep the ground beside it.
      dialog.body.append(fromLabel, firsts, toLabel, palette.element, ...(box === null ? [] : [edge]));
    },
  };
}

/** The grounds `held` names, each with its count, as one tab stop walked with the arrows, Home and End;
 *  the one `chosen` names lit. */
function groundList(
  words: EditorMessages['terrain'],
  held: readonly (readonly [string, number])[],
  chosen: () => string,
  pick: (ground: string) => void,
): HTMLElement {
  const list = element('div', 'editor-fill__from');
  list.setAttribute('role', 'radiogroup');
  list.setAttribute('aria-label', words.fill.from);
  const choices = held.map(([ground, count]) => {
    const choice = button('editor-fill__ground');
    choice.setAttribute('role', 'radio');
    choice.dataset.ground = ground;
    const name = groundName(words, ground);
    write(choice, formatMessage(words.fill.held, { ground: name, count: formatNumber(count) }));
    setTip(choice, formatMessage(words.palette.swatchTip, { ground: name, material: ground }));
    choice.addEventListener('click', () => {
      pick(ground);
      light();
    });
    return choice;
  });
  const light = (): void => {
    for (const choice of choices) {
      const on = choice.dataset.ground === chosen();
      setAttribute(choice, 'aria-checked', String(on));
      choice.tabIndex = on ? 0 : -1;
    }
  };
  // The grounds wrap into lines: left and right step along them, up and down too.
  list.addEventListener('keydown', (event) => {
    const at = event.target instanceof HTMLButtonElement ? choices.indexOf(event.target) : -1;
    if (at < 0) return;
    const next = rowWalk(event.key, at, choices.length) ?? lineWalk(event.key, at, choices.length);
    const target = next === null ? undefined : choices[next];
    if (target === undefined) return;
    event.preventDefault();
    target.click();
    target.focus();
  });
  list.append(...choices);
  light();
  return list;
}

/** The form of „Ustaw wysokość…”: the height on a slider with its exact number beside it, which refuses
 *  a value outside the range on a line of its own. */
export function heightForm({ words, choices }: FillFormDeps): FillForm {
  const own = words.fill;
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
    fill: () => ({ kind: 'height', height }),
    chosen: () => ({ height }),
    mount(dialog, settle) {
      settled = settle;
      const line = element('div', 'editor-terrain__height');
      line.append(slider.element, exact.input);
      const water = element('p', 'editor-note');
      write(water, own.water);
      dialog.body.append(line, exact.note, water);
    },
  };
}
