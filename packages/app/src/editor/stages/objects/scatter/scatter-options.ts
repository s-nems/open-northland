import { DENSITY, type ScatterOptions } from '@open-northland/editor/objects';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';
import { createSlider } from '../../../controls/slider.js';
import { controlRow, switchRow } from '../../../controls/tool-card/rows.js';
import type { BrushSource } from './brush.js';

/** The steps of „Gęstość” each word names: 1 and 2 „rzadko”, 3 „średnio”, 4 and 5
 *  „gęsto”. */
const SPARSE_TO = 2;
const MEDIUM_AT = 3;

/** The keys of the brush's own controls, which find each again. */
export const SCATTER_KEYS = {
  density: 'objects.density',
  onlyWhere: 'objects.onlyWhere',
  mixedAges: 'objects.mixedAges',
} as const;

/** What the brush of „Postaw” sets besides its size, each part for the caller to lay in its group. */
export interface ScatterOptionsPanel {
  /** „Gęstość” with its word. */
  readonly density: HTMLElement;
  /** „Skład” for a set of several parts, at least one of which stays on. */
  readonly mix: HTMLElement;
  /** „Różny wiek” for a set whose plants grow in stages. */
  readonly mixedAges: HTMLElement;
  /** „Tylko tam, gdzie to rośnie” for what is known to grow somewhere. */
  readonly onlyWhere: HTMLElement;
  /** Show the options of brushing `source` as they stand, or hide every part with null. */
  show(source: BrushSource | null, options: ScatterOptions): void;
}

export function createScatterOptions(
  words: EditorMessages['objects'],
  onChange: (next: Partial<Omit<ScatterOptions, 'size' | 'replace'>>) => void,
): ScatterOptionsPanel {
  const { scatter } = words;
  const density = createSlider(scatter.density, scatter.densityTip, { ...DENSITY, step: 1 }, (value) =>
    onChange({ density: value }),
  );
  // „Gęstość” says its word beside its number, which takes a wider column.
  density.element.classList.add('editor-objects__worded');
  density.input.setAttribute(KEY_ATTRIBUTE, SCATTER_KEYS.density);
  const onlyWhere = switchRow(scatter.onlyWhere, scatter.onlyWhereTip, SCATTER_KEYS.onlyWhere, (on) =>
    onChange({ onlyWhereItGrows: on }),
  );
  const mixedAges = switchRow(scatter.mixedAges, scatter.mixedAgesTip, SCATTER_KEYS.mixedAges, (on) =>
    onChange({ mixedAges: on }),
  );
  const mixChips = element('div', 'editor-objects__chips');
  mixChips.setAttribute('role', 'toolbar');
  mixChips.setAttribute('aria-label', scatter.mix);
  const mix = controlRow(scatter.mix, mixChips);
  mix.classList.add('editor-objects__mix');
  let parts: readonly HTMLButtonElement[] = [];
  let partsOf: BrushSource | null = null;
  let held: ReadonlySet<number> = new Set();
  const roving = rovingGrid(mixChips, (): GridLines => [[...parts]]);

  /** One chip a part, made again only when the source changes. */
  const showParts = (source: BrushSource): void => {
    if (partsOf?.key === source.key) return;
    partsOf = source;
    parts = source.parts.map((label, at) => {
      const chip = button('on-button editor-objects__filter');
      write(chip, label);
      chip.addEventListener('click', () => {
        const next = new Set(held);
        if (next.has(at)) {
          // One part always stays on: a stroke of nothing would be no stroke.
          if (next.size === 1) return;
          next.delete(at);
        } else next.add(at);
        onChange({ parts: next });
      });
      return chip;
    });
    mixChips.replaceChildren(...parts);
  };
  return {
    density: density.element,
    mix,
    mixedAges: mixedAges.row,
    onlyWhere: onlyWhere.row,
    show(source, options) {
      setHidden(density.element, source === null);
      if (source === null) {
        setHidden(mix, true);
        setHidden(mixedAges.row, true);
        setHidden(onlyWhere.row, true);
        return;
      }
      const word =
        options.density <= SPARSE_TO
          ? scatter.densityWords.sparse
          : options.density === MEDIUM_AT
            ? scatter.densityWords.medium
            : scatter.densityWords.dense;
      density.show(options.density, formatMessage(scatter.densityValue, { value: options.density, word }));
      setHidden(onlyWhere.row, !source.habitat);
      onlyWhere.control.update(options.onlyWhereItGrows, true);
      setHidden(mixedAges.row, !source.grows);
      mixedAges.control.update(options.mixedAges, true);
      showParts(source);
      setHidden(mix, source.parts.length < 2);
      held = options.parts;
      for (const [at, chip] of parts.entries()) {
        const on = options.parts.has(at);
        setAttribute(chip, 'aria-pressed', String(on));
        const last = on && options.parts.size === 1;
        setAttribute(chip, 'aria-disabled', String(last));
        setTip(chip, last ? scatter.mixLast : scatter.mixTip);
      }
      roving.rest();
    },
  };
}
