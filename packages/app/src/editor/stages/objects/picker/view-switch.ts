import { element, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { walkStripWithArrows } from '../../../controls/walk.js';

/** What the catalogue lists of the graphics the editor lists' groups place: every graphic on its own,
 *  or each group in their place. */
export type CatalogueView = 'graphics' | 'groups';
const VIEWS: readonly CatalogueView[] = ['graphics', 'groups'];

/** The switch between the groups and the single graphics. */
export interface ViewSwitch {
  readonly element: HTMLElement;
  view(): CatalogueView;
  /** Stand on `view`; `changed` hears it where it moved. */
  pick(view: CatalogueView): void;
}

/** „Grafiki” and „Grupy” on one line under a caption, starting on the graphics. */
export function createViewSwitch(words: EditorMessages['objects']['view'], changed: () => void): ViewSwitch {
  const root = element('div', 'editor-objects__view');
  const caption = element('span', 'editor-objects__caption');
  write(caption, words.caption);
  let view: CatalogueView = 'graphics';
  const strip = createSegmented(VIEWS, words.caption, (next) => switcher.pick(next));
  const syncKeys = walkStripWithArrows(strip.element);
  root.append(caption, strip.element);
  const draw = (): void => {
    strip.update(
      {
        graphics: { label: words.graphics, tooltip: words.graphicsTip },
        groups: { label: words.groups, tooltip: words.groupsTip },
      },
      view,
    );
    syncKeys();
  };
  const switcher: ViewSwitch = {
    element: root,
    view: () => view,
    pick(next) {
      if (next === view) return;
      view = next;
      draw();
      changed();
    },
  };
  draw();
  return switcher;
}
