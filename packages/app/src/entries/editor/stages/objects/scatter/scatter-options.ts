import { DENSITY, type ScatterOptions } from '@open-northland/editor/objects';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createSlider } from '../../../controls/slider.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';
import { optionSwitch } from '../options/options.js';
import type { BrushSource } from './brush.js';

/** The steps of „Gęstość” each word names: 1 and 2 „rzadko”, 3 „średnio”, 4 and 5
 *  „gęsto”. */
const SPARSE_TO = 2;
const MEDIUM_AT = 3;

export interface ScatterOptionsPanel {
  readonly element: HTMLElement;
  /** Show the options of brushing `source` as they stand. */
  show(source: BrushSource, options: ScatterOptions): void;
}

/**
 * The options of „Postaw” brushing: „Rozmiar pędzla”, „Gęstość” with its word, „Tylko
 * tam, gdzie to rośnie” for what is known to grow somewhere, „Różny wiek” for plants that grow in stages,
 * „Zastępuj” for landscape objects, „Skład” for a preset of several parts, at least one of which stays on.
 */
export function createScatterOptions(
  words: EditorMessages['objects'],
  onChange: (next: Partial<ScatterOptions>) => void,
): ScatterOptionsPanel {
  const { scatter } = words;
  const root = element('div', 'editor-objects__scatter');
  const size = createSlider(scatter.size, scatter.sizeTip, BRUSH_SIZE, (value) => onChange({ size: value }));
  const density = createSlider(scatter.density, scatter.densityTip, { ...DENSITY, step: 1 }, (value) =>
    onChange({ density: value }),
  );
  // „Gęstość” says its word beside its number, which takes a wider column.
  density.element.classList.add('editor-objects__worded');
  const onlyWhere = optionSwitch(scatter.onlyWhere, scatter.onlyWhereTip, (on) =>
    onChange({ onlyWhereItGrows: on }),
  );
  const mixedAges = optionSwitch(scatter.mixedAges, scatter.mixedAgesTip, (on) =>
    onChange({ mixedAges: on }),
  );
  const replace = optionSwitch(words.options.replace, scatter.replaceTip, (on) => onChange({ replace: on }));
  // „Skład” leads its chips on their line, so the options stay low enough for the catalogue.
  const mix = element('div', 'editor-objects__chips editor-objects__mix');
  mix.setAttribute('role', 'toolbar');
  mix.setAttribute('aria-label', scatter.mix);
  const mixCaption = element('span', 'editor-objects__caption');
  write(mixCaption, scatter.mix);
  mix.append(mixCaption);
  let parts: readonly HTMLButtonElement[] = [];
  let partsOf: BrushSource | null = null;
  let held: ReadonlySet<number> = new Set();
  const roving = rovingGrid(mix, (): GridLines => [[...parts]]);
  // „Różny wiek” and „Zastępuj” share a line, so the options stay low enough for the catalogue.
  const switches = element('div', 'editor-objects__switches');
  switches.append(mixedAges.row, replace.row);
  root.append(size.element, density.element, onlyWhere.row, switches, mix);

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
    mix.replaceChildren(mixCaption, ...parts);
  };
  return {
    element: root,
    show(source, options) {
      size.show(options.size);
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
      // Herds and shoals sow free ground alone.
      const replaces = source.sowing.sows === 'landscape';
      setHidden(replace.row, !replaces);
      replace.control.update(options.replace, true);
      setHidden(switches, !source.grows && !replaces);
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
