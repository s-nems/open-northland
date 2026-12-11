import type { ObjectSection } from '@open-northland/editor/objects';
import { setHidden } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { noteLine } from '../../../controls/note.js';
import { createTreeNav } from '../picker/tree-nav.js';
import type { EraserOptions } from './erase-tool.js';

export interface EraseOptionsPanel {
  /** What the eraser takes off: the catalogue's tree. */
  readonly filter: HTMLElement;
  /** The line that says what a stroke does. */
  readonly note: HTMLElement;
  /** Show the filter as `options` holds it, or hide both parts with null. */
  show(options: EraserOptions | null): void;
}

/** What „Gumka” sets besides its size: what it takes off, as the catalogue's tree of the sections
 *  `present` holds, and the line that says what a stroke does. */
export function createEraseOptions(
  words: EditorMessages['objects'],
  present: ReadonlySet<ObjectSection>,
  onChange: (next: Partial<EraserOptions>) => void,
  signal: AbortSignal,
): EraseOptionsPanel {
  const { eraser } = words;
  const nav = createTreeNav(
    words,
    { label: eraser.filter, all: eraser.all, allTip: eraser.allTip },
    present,
    (filter) => onChange({ filter }),
    signal,
  );
  const note = noteLine(eraser.note);
  return {
    filter: nav.element,
    note,
    show(options) {
      setHidden(nav.element, options === null);
      setHidden(note, options === null);
      if (options !== null) nav.show(options.filter);
    },
  };
}
