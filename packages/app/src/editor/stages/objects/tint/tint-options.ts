import { NO_OBJECT_TINT } from '@open-northland/editor/model';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import { element } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { noteLine } from '../../../controls/note.js';
import { withRecent } from '../../../controls/recent.js';
import { createSlider } from '../../../controls/slider.js';
import { createTintPalette } from '../../../tints/tint-palette.js';
import type { ObjectTintOptions } from './tint-tool.js';

export interface ObjectTintPanel {
  readonly element: HTMLElement;
  show(options: ObjectTintOptions): void;
  /** A stroke tinted with `entry`: it joins „Ostatnie”. */
  used(entry: number): void;
}

/**
 * The block of „Barwa”: the palette of the game's vertex colour table with „Ostatnie” and „Bez barwy”,
 * „Rozmiar pędzla”, and the line that says what a stroke does. Before the table is read the tool holds
 * „Bez barwy”; once it is, an author who chose nothing yet gets its first tint, so a first stroke paints.
 */
export function createObjectTintOptions(
  words: EditorMessages,
  table: Promise<readonly number[] | null>,
  onChange: (next: Partial<ObjectTintOptions>) => void,
): ObjectTintPanel {
  const own = words.objects.tint;
  const root = element('div', 'editor-objects__tint');
  let recent: readonly number[] = [];
  let chosen = NO_OBJECT_TINT;
  const palette = createTintPalette(
    words.terrain,
    { pick: (entry) => onChange({ entry }), showOn: () => {} },
    { noneTip: own.noneTip },
  );
  const size = createSlider(words.terrain.size, words.terrain.sizeTip, BRUSH_SIZE, (value) =>
    onChange({ size: value }),
  );
  root.append(palette.element, size.element, noteLine(own.note));
  void table.then((colours) => {
    palette.setTable(colours);
    if (chosen === NO_OBJECT_TINT && recent.length === 0) onChange({ entry: palette.first() });
  });
  return {
    element: root,
    show(options) {
      chosen = options.entry;
      palette.show(options.entry, recent);
      size.show(options.size);
    },
    used(entry) {
      recent = withRecent(recent, entry);
      palette.show(chosen, recent);
    },
  };
}
