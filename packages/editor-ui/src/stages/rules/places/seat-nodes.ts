import type { Seat } from '@open-northland/data';
import { placeSize, type ScriptEdit, setSeatNode } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { ownerSeats, type Place, type ScriptDocument } from '@open-northland/map-format';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import type { GuardedMap, RuleMarks } from '../../../marks/rule-marks.js';
import type { RuleReading } from '../../../reading/reading.js';
import { previewOf } from '../../../rule-lines/map-picks.js';
import { focusBack } from '../../../shell/map/armed.js';
import { sectionHead } from '../things/section.js';

/** A point or an area, which each seat may have one of. */
type SeatPlace = Exclude<Place, { readonly kind: 'square' }>;

export interface SeatNodesDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly script: () => ScriptDocument;
  readonly commit: (edit: ScriptEdit) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** A place as its mark labels it. */
  readonly label: (place: Place) => string;
}

/**
 * „Miejsca graczy”: where the place of each seat stands, for a place each seat has one of. A seat's
 * row says its node, or that it stands where the place itself does, with „Wskaż na mapie” to give the
 * seat a node of its own and „Jak miejsce” to take it away. It lists the seats that have one of the
 * place; a place that follows a group shows none.
 */
export function createSeatNodes(deps: SeatNodesDeps): {
  readonly element: HTMLElement;
  show(place: Place): void;
} {
  const own = deps.words.places.seatNodes;
  const root = element('section', 'editor-thing__setting editor-place__seats');
  const rows = element('div', 'editor-place__seatrows');
  root.append(sectionHead(own.title, null), rows);

  /** „Wskaż na mapie”: a click gives `seat` its own node of `place`. */
  function pick(place: SeatPlace, seat: Seat, back: HTMLElement): void {
    const name = deps.reading.names.seatText(seat, 'oblique');
    const label = `${deps.label(place)} · ${deps.reading.names.seatText(seat)}`;
    deps.map.arm({
      purpose: formatMessage(own.banner, { seat: name }),
      detail: own.tip,
      mouse: deps.words.slots.mice.point,
      drag: null,
      dragging: (at) => deps.marks.preview(previewOf(place.kind, at, placeSize(place), label)),
      dropped: () => deps.marks.preview(null),
      picked: (at) => {
        deps.marks.preview(null);
        deps.commit(setSeatNode(deps.script(), place.id, seat, { hx: at.col, hy: at.row }));
        focusBack(back);
      },
      stays: false,
      keepsView: true,
      cancelled: () => {
        deps.marks.preview(null);
        focusBack(back);
      },
    });
  }

  return {
    element: root,
    show(place) {
      const each = place.kind !== 'square' && place.perSeat === true && place.follows === undefined;
      setHidden(root, !each);
      if (place.kind === 'square' || !each) return;
      const nodes = new Map((place.seatNodes ?? []).map((node) => [node.seat, node]));
      // Only a seat that has one of the place can stand apart: the seats of `ownerSeats`.
      const listed = ownerSeats(deps.script());
      rows.replaceChildren(
        ...listed.map((seat) => {
          const node = nodes.get(seat);
          const row = element('div', 'editor-place__seatrow');
          const name = element('span', 'editor-place__seatname');
          write(name, deps.reading.names.seatText(seat));
          const chip = deps.reading.names.seatChip(seat);
          if (chip !== undefined) row.style.setProperty('--seat-fill', chip.fill);
          const where = element('span', 'editor-place__seatwhere');
          write(where, node === undefined ? own.asPlace : formatMessage(own.at, { x: node.hx, y: node.hy }));
          const set = button('on-button');
          write(set, own.pick);
          set.addEventListener('click', () => pick(place, seat, set));
          const clear = button('on-button');
          write(clear, own.clear);
          setHidden(clear, node === undefined);
          clear.addEventListener('click', () => {
            deps.commit(setSeatNode(deps.script(), place.id, seat, null));
            focusBack(set);
          });
          row.append(name, where, set, clear);
          return row;
        }),
      );
    },
  };
}
