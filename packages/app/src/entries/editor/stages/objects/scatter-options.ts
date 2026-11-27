import { DENSITY, type ScatterOptions } from '@open-northland/editor/objects';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createSlider } from '../../controls/slider.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import type { PresetEntry } from './presets.js';

/** The steps of „Gęstość” each word names (UI.md "Options"): 1 and 2 „rzadko”, 3 „średnio”, 4 and 5
 *  „gęsto”. */
const SPARSE_TO = 2;
const MEDIUM_AT = 3;

export interface ScatterOptionsPanel {
  readonly element: HTMLElement;
  /** Show the options of `entry` as they stand; `grows` says whether „Różny wiek” changes anything. */
  show(entry: PresetEntry, options: ScatterOptions, grows: boolean): void;
}

/**
 * The options of „Rozsiej” (UI.md "Options"): „Rozmiar pędzla”, „Gęstość” with its word, „Tylko tam, gdzie
 * to rośnie” for what grows, „Różny wiek” for plants that grow in stages, „Skład” for a preset of several
 * parts, at least one of which stays on, and the line that says what a stroke does.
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
  const switchRow = (label: string, tip: string, toggle: (on: boolean) => void) => {
    const row = element('label', 'editor-objects__all');
    const caption = element('span', 'editor-objects__caption');
    write(caption, label);
    const control = createSwitch(label, tip, toggle);
    row.append(control.element, caption);
    return { row, control };
  };
  // „Gęstość” says its word beside its number, which takes a wider column.
  density.element.classList.add('editor-objects__worded');
  const onlyWhere = switchRow(scatter.onlyWhere, scatter.onlyWhereTip, (on) =>
    onChange({ onlyWhereItGrows: on }),
  );
  const mixedAges = switchRow(scatter.mixedAges, scatter.mixedAgesTip, (on) => onChange({ mixedAges: on }));
  const mix = element('div', 'editor-objects__mix');
  const mixCaption = element('span', 'editor-objects__caption');
  write(mixCaption, scatter.mix);
  const chips = element('div', 'editor-objects__chips');
  chips.setAttribute('role', 'toolbar');
  chips.setAttribute('aria-label', scatter.mix);
  mix.append(mixCaption, chips);
  let parts: readonly HTMLButtonElement[] = [];
  let partsOf: PresetEntry | null = null;
  let held: ReadonlySet<number> = new Set();
  const roving = rovingGrid(chips, (): GridLines => [[...parts]]);
  const note = element('p', 'editor-note');
  write(note, scatter.note);
  root.append(size.element, density.element, onlyWhere.row, mixedAges.row, mix, note);

  /** One chip a part, made again only when the preset changes. */
  const showParts = (entry: PresetEntry): void => {
    if (partsOf === entry) return;
    partsOf = entry;
    parts = entry.parts.map((label, at) => {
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
    chips.replaceChildren(...parts);
  };
  return {
    element: root,
    show(entry, options, grows) {
      size.show(options.size);
      const word =
        options.density <= SPARSE_TO
          ? scatter.densityWords.sparse
          : options.density === MEDIUM_AT
            ? scatter.densityWords.medium
            : scatter.densityWords.dense;
      density.show(options.density, formatMessage(scatter.densityValue, { value: options.density, word }));
      const { sows } = entry.preset;
      setHidden(onlyWhere.row, sows !== 'landscape');
      onlyWhere.control.update(options.onlyWhereItGrows, true);
      setHidden(mixedAges.row, !grows);
      mixedAges.control.update(options.mixedAges, true);
      showParts(entry);
      setHidden(mix, entry.parts.length < 2);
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
