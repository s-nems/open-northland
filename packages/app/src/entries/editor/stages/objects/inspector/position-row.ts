import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { LatticeNode } from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { createNumberField } from '../../../controls/number-field.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { nodePlace, type ShowPlace, showOnMapButton } from '../../../shell/map/show-on-map.js';
import { inspectorLine, inspectorRow } from './parts.js';

export interface PositionRowSpec {
  readonly words: EditorMessages;
  /** The map's size in cells. */
  readonly terrain: { readonly width: number; readonly height: number };
  readonly at: LatticeNode;
  /** The keys of the two fields, which the keyboard finds again once they are drawn anew. */
  readonly keys: { readonly x: string; readonly y: string };
  /** Move the thing to node `to`, as the map lets it. */
  readonly move: (to: LatticeNode) => void;
  readonly showPlace: ShowPlace;
  /** What the last move said, shown under the fields. */
  readonly said: HTMLElement;
}

/** „Pozycja (hexy)”: the node's two numbers, each typed and committed moving the thing, and the button
 *  that shows the node on the map. */
export function positionRow(spec: PositionRowSpec): HTMLElement {
  const own = spec.words.objects.properties;
  const { at } = spec;
  const axis = (
    key: string,
    label: string,
    cells: number,
    value: number,
    moved: (to: number) => LatticeNode,
  ) => {
    const most = cells * HALF_CELLS_PER_CELL - 1;
    const number = createNumberField(
      label,
      own.positionTip,
      { least: 0, most },
      formatMessage(own.positionRange, { most }),
      (to) => spec.move(moved(to)),
    );
    // A typed node moves the thing on the map: it is an edit, which waits for the field's commit.
    delete number.input.dataset.toolSetting;
    number.input.setAttribute(KEY_ATTRIBUTE, key);
    number.show(value);
    return number;
  };
  const x = axis(spec.keys.x, own.x, spec.terrain.width, at.hx, (hx) => ({ hx, hy: at.hy }));
  const y = axis(spec.keys.y, own.y, spec.terrain.height, at.hy, (hy) => ({ hx: at.hx, hy }));
  const show = showOnMapButton(spec.words.shell, () => spec.showPlace(nodePlace(at.hx, at.hy)));
  const pair = inspectorLine(x.input, y.input, show);
  pair.classList.add('editor-objects__position');
  return inspectorRow(own.position, [pair, x.note, y.note, spec.said]);
}
