import type { Place, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import {
  type Bounds,
  coversMap,
  PLACE_SIZE,
  type PlaceSpot,
  placeSize,
  type ScriptEdit,
  type ScriptIndex,
  setPlaceSpot,
  wholeMapSize,
} from '@open-northland/editor/rules';
import { button, element, setHidden, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { NodeGrid } from '../../../layers/range.js';
import { focusBack } from '../../../shell/armed.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createShowOnMap } from '../../../shell/map/show-on-map.js';
import { createNote } from '../../../shell/note.js';
import { field, HOME_ATTRIBUTE, numberControl } from '../addons/fields.js';
import { rangedLabel, typedTexts } from '../addons/parts.js';
import { type GuardedMap, mapPlaceOf, type RuleMarks } from '../map-marks.js';
import type { RuleReading } from '../reading.js';
import { CLICKED_SIZE, DRAGS, MIN_SIZE, previewOf } from '../slots/map-picks.js';
import { createThingHead } from '../things/head.js';
import type { PlanUse, ThingLine } from '../things/lines.js';
import type { ThingActions } from '../things/tab.js';
import { createLineUses } from '../things/uses.js';

/** The numbers of a place the form edits, each its field's key. */
type Spot = 'hx' | 'hy' | 'size';
const WHOLE = /^\s*-?\d+\s*$/;

export interface PlaceFormDeps {
  readonly words: EditorMessages['rules'];
  readonly shell: EditorMessages['shell'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  /** The map's lattice, which bounds a position. */
  readonly nodes: NodeGrid;
  readonly actions: ThingActions;
  readonly commit: (edit: ScriptEdit) => void;
  readonly open: (line: ThingLine) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  readonly showAll: (place: Place) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** A place as running text names it: „„Plaża””, or where it lies without a name. */
  readonly name: (place: Place) => string;
  /** A place as its mark labels it: its name, or where it lies without one. */
  readonly label: (place: Place) => string;
  /** Bring what `place` covers into view: after it moved or grew. */
  readonly follow: (place: Place) => void;
}

export interface PlaceForm {
  readonly element: HTMLElement;
  show(place: Place): void;
  focusName(): void;
  /** After an undo or redo took `was` to `place`: the keyboard on its name, or on the number that
   *  changed. */
  focusChanged(was: Place | undefined, place: Place): void;
  focusRule(rule: RuleId): boolean;
}

/** Whether a place lies on the map's lattice. */
export function onMap(place: { readonly hx: number; readonly hy: number }, nodes: NodeGrid): boolean {
  return place.hx >= 0 && place.hy >= 0 && place.hx < nodes.width && place.hy < nodes.height;
}

/**
 * A place's form: its name, what a place of its kind is, x, y
 * and the range or half side in hexes, drawn on the map while typed, „Wskaż na mapie od nowa”, where a
 * click sets the centre and a drag the size, and the rules and computer plans that use it. Each number
 * kept is one undo step, and the rules that name the place follow it.
 */
export function createPlaceForm(deps: PlaceFormDeps): PlaceForm {
  const { words, reading, index, nodes } = deps;
  const own = words.places;
  const { form } = words.addons;
  const root = element('article', 'editor-thing editor-place');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  let shown: Place | null = null;

  const head = createThingHead({
    deleteLabel: words.things.delete,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.actions.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.actions.delete(shown.id);
    },
    home: () => root,
  });
  const lead = element('p', 'editor-note editor-thing__lead');
  const offMap = element('p', 'editor-thing__warning');
  write(offMap, own.offMapWarning);

  // ---------- where it lies and how far it reaches ----------
  const bounds: Readonly<Record<Spot, Bounds>> = {
    hx: { min: 0, max: nodes.width - 1 },
    hy: { min: 0, max: nodes.height - 1 },
    size: PLACE_SIZE,
  };
  const numberOf = (place: Place, spot: Spot): number => (spot === 'size' ? placeSize(place) : place[spot]);
  const writeSpot = (change: Partial<Record<Spot, number>>): void => {
    if (shown === null) return;
    deps.marks.preview(null);
    const { hx, hy, size } = { hx: shown.hx, hy: shown.hy, size: placeSize(shown), ...change };
    commitSpot(shown.id, { hx, hy, size });
  };
  /** Write place `id` at `spot`, and bring what it covers into view. */
  const commitSpot = (id: Place['id'], spot: PlaceSpot): void => {
    deps.commit(setPlaceSpot(deps.script(), id, spot));
    const moved = deps.script().places.find((each) => each.id === id);
    if (moved !== undefined) deps.follow(moved);
  };
  const inputs = new Map<Spot, HTMLInputElement>();
  const notes: HTMLElement[] = [];
  const numbers = (spot: Spot, label: string) => {
    const note = createNote(true);
    const control = numberControl<Place>({
      key: `place.${spot}`,
      label,
      read: (place) => numberOf(place, spot),
      bounds: () => bounds[spot],
      tip: spot === 'size' ? own.sizeTip : form.bounds,
      note,
      texts: typedTexts(form, 'number'),
      write: (value) => writeSpot({ [spot]: value }),
    });
    notes.push(note.element);
    inputs.set(spot, control.input);
    // What the author types is drawn at once; it becomes a step when kept.
    control.input.addEventListener('input', () => {
      // A new value typed clears what the field said of the last one; a cut one says so again.
      setHidden(note.element, true);
      preview();
    });
    const shownField = field(
      rangedLabel(form, label, bounds[spot], false),
      control.element,
      form.units.hexes,
      note,
    );
    return { control, element: shownField.element, label: shownField.label };
  };
  const x = numbers('hx', words.slots.fields.x);
  const y = numbers('hy', words.slots.fields.y);
  const size = numbers('size', own.sizes.area);
  // While the place reaches the whole map, its size reads as „cała mapa”, not as a number to type.
  const wholeValue = element('span', 'editor-place__whole-value');
  write(wholeValue, own.wholeMapValue);
  const wholeSize = field(own.sizes.area, wholeValue, null, createNote());
  const grid = element('div', 'editor-addon__grid editor-place__numbers');
  grid.append(x.element, y.element, size.element, wholeSize.element);
  grid.addEventListener('focusout', (event) => {
    if (event.relatedTarget instanceof Node && grid.contains(event.relatedTarget)) return;
    deps.marks.preview(null);
    if (shown !== null) setHidden(offMap, onMap(shown, nodes));
  });
  /** The size each place had before „Cała mapa” was switched on this session, which switching it off
   *  gives back; a place that reached the whole map already takes a new place's size, short of the map. */
  const before = new Map<Place['id'], number>();
  const whole = createSwitch(own.wholeMap, own.wholeMapTip, (on) => {
    if (shown === null || shown.kind === 'point') return;
    if (on) before.set(shown.id, placeSize(shown));
    const reach = wholeMapSize(nodes);
    writeSpot({ size: on ? reach : (before.get(shown.id) ?? Math.min(CLICKED_SIZE, reach - 1)) });
  });
  whole.element.setAttribute(KEY_ATTRIBUTE, 'place.whole');
  const wholeRow = element('label', 'editor-addon__switch editor-place__whole');
  const wholeText = element('span', '');
  write(wholeText, own.wholeMap);
  wholeRow.append(wholeText, whole.element);
  const centreOnly = element('p', 'editor-note');
  write(centreOnly, own.centreOnly);
  const hint = element('p', 'editor-note editor-addon__hint');
  write(hint, words.slots.fields.hint);
  const repick = button('on-button');
  write(repick, own.repick);
  repick.addEventListener('click', repickOnMap);
  const show = createShowOnMap(deps.shell);
  const spotTools = element('div', 'editor-place__tools');
  spotTools.append(show.element, repick);

  /** The place as the fields hold it now, a field that holds no number the place's own; the size as the
   *  field keeps it. */
  function typed(place: Place): PlaceSpot {
    const read = (spot: Spot): number => {
      const text = inputs.get(spot)?.value ?? '';
      return WHOLE.test(text) ? Number(text) : numberOf(place, spot);
    };
    const size = Math.min(bounds.size.max, Math.max(bounds.size.min, read('size')));
    return { hx: read('hx'), hy: read('hy'), size };
  }
  /** The place drawn as typed; a position off the map draws nothing and says so beside the fields. */
  function preview(): void {
    if (shown === null) return;
    const at = typed(shown);
    const inside = onMap(at, nodes);
    setHidden(offMap, inside);
    deps.marks.preview(
      inside ? previewOf(shown.kind, { col: at.hx, row: at.hy }, at.size ?? 0, deps.label(shown)) : null,
    );
  }

  /** „Wskaż na mapie od nowa”: a click moves the place, a drag from its new centre sets its size too. */
  function repickOnMap(): void {
    const place = shown;
    if (place === null) return;
    const { kind } = place;
    const sized = (dragged: number): number =>
      dragged === 0 ? placeSize(place) : Math.max(MIN_SIZE, dragged);
    deps.map.arm({
      purpose: formatMessage(own.repickBanners[kind], { name: deps.name(place) }),
      detail: own.repickTips[kind],
      mouse: words.slots.mice[kind],
      drag: DRAGS[kind],
      dragging: (at, dragged) => deps.marks.preview(previewOf(kind, at, sized(dragged), deps.label(place))),
      dropped: () => deps.marks.preview(null),
      picked: (at, dragged) => {
        deps.marks.preview(null);
        commitSpot(place.id, { hx: at.col, hy: at.row, size: sized(dragged) });
        focusBack(repick);
      },
      stays: false,
      keepsView: true,
      cancelled: () => {
        deps.marks.preview(null);
        focusBack(repick);
      },
    });
  }

  // ---------- who uses it ----------
  const uses = createLineUses({
    words,
    heading: own.usedBy,
    computer: own.computer,
    reading,
    index,
    open: deps.open,
    openPlan: deps.openPlan,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    home: () => root,
  });

  root.append(head.element, lead, offMap, grid, wholeRow, centreOnly, hint, spotTools, uses.element);

  const focusSpot = (spot: Spot): void => {
    const input = root.querySelector<HTMLInputElement>(`[${KEY_ATTRIBUTE}="place.${spot}"]`);
    input?.focus();
    input?.select();
  };

  return {
    element: root,
    show(place) {
      const kind = place.kind;
      // What the fields said of another place's numbers goes with it.
      if (place.id !== shown?.id) for (const note of notes) setHidden(note, true);
      shown = place;
      head.show({
        field: own.names[kind],
        label: place.label,
        unnamed: own.unnamed[kind],
        number: null,
        about: own.about,
      });
      write(lead, own.leads[kind]);
      setHidden(offMap, onMap(place, nodes));
      show.set(() => deps.map.showPlace(mapPlaceOf(place, nodes)), deps.label(place));
      x.control.show(place, true);
      y.control.show(place, true);
      if (kind !== 'point') {
        const label = own.sizes[kind];
        size.control.show(place, true);
        size.control.input.setAttribute('aria-label', label);
        write(size.label, rangedLabel(form, label, bounds.size, false));
      }
      const covers = coversMap(place, nodes);
      setHidden(size.element, kind === 'point' || covers);
      write(wholeSize.label, own.sizes[kind === 'point' ? 'area' : kind]);
      setHidden(wholeSize.element, !covers);
      whole.update(covers, true);
      setHidden(wholeRow, kind === 'point');
      setHidden(centreOnly, kind !== 'area' || placeSize(place) !== 0);
      uses.show(place.id, own.unused[kind]);
    },
    focusName: () => head.focusName(),
    focusChanged(was, place) {
      if (was === undefined || was.label !== place.label) head.focusName();
      else if (was.hx !== place.hx || was.hy !== place.hy) focusSpot('hx');
      else if (coversMap(place, nodes) || coversMap(was, nodes)) whole.element.focus();
      else focusSpot('size');
    },
    focusRule: (rule) => uses.focusRule(rule),
  };
}
