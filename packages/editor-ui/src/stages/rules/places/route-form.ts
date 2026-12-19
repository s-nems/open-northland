import {
  type Bounds,
  moveRouteNode,
  removeRouteNode,
  reverseRoute,
  type ScriptEdit,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { ROUTE_NODES_MIN, type Route, type RuleId } from '@open-northland/map-format';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { createNote } from '../../../controls/note.js';
import { mapPlaceOf } from '../../../marks/rule-marks.js';
import type { MapPickDeps } from '../../../rule-lines/map-picks.js';
import { editRoute } from '../../../rule-lines/route-picks.js';
import { focusBack } from '../../../shell/map/armed.js';
import { createShowOnMap } from '../../../shell/map/show-on-map.js';
import { type Control, field, HOME_ATTRIBUTE, numberControl, removeButton } from '../form/fields.js';
import { typedTexts } from '../form/parts.js';
import { createThingHead } from '../things/head.js';
import { createLineUses } from '../things/uses.js';
import { onMap, type PlaceFormDeps } from './form.js';

export interface RouteFormDeps extends PlaceFormDeps {
  /** What the route's edit on the map needs: the map, its marks and where it says a refusal. */
  readonly picks: MapPickDeps;
}

export interface RouteForm {
  readonly element: HTMLElement;
  show(route: Route): void;
  focusName(): void;
  /** After an undo or redo took `was` to `route`: the keyboard on its name, or on the list of its
   *  points when they changed. */
  focusChanged(was: Route | undefined, route: Route): void;
  focusRule(rule: RuleId): boolean;
}

/** The two numbers of a route's point, each its field's key. */
type Axis = 'hx' | 'hy';

/** One point of the list: its two number fields. */
interface PointRow {
  readonly element: HTMLElement;
  readonly controls: readonly Control<Route>[];
  readonly remove: HTMLButtonElement;
}

/**
 * A route's form: its name, what a route is, its points in walking order, each with its position typed
 * and a cross that takes it off, „Edytuj na mapie”, where the points are dragged, put in and taken away,
 * „Odwróć kierunek”, and the rules and computer plans that use it. Each change kept is one undo step.
 */
export function createRouteForm(deps: RouteFormDeps): RouteForm {
  const { words, reading, index, nodes } = deps;
  const own = words.places;
  const said = own.route;
  const { form } = words;
  const root = element('article', 'editor-thing editor-place editor-route');
  root.tabIndex = -1;
  root.setAttribute(HOME_ATTRIBUTE, '');
  let shown: Route | null = null;

  const head = createThingHead({
    deleteLabel: words.things.delete,
    explain: words.things.explainThing,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.actions.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.actions.delete(shown.id);
    },
    home: () => root,
  });
  const offMap = element('p', 'editor-thing__warning');
  write(offMap, said.offMapWarning);

  const commit = (edit: ScriptEdit): void => {
    deps.commit(edit);
    const moved = deps.script().places.find((each) => each.id === shown?.id);
    if (moved !== undefined) deps.follow(moved);
  };

  // ---------- its points ----------
  const title = element('h3', 'editor-thing__heading');
  write(title, said.points);
  const count = element('span', 'editor-thing__count');
  title.append(count);
  const list = element('ol', 'editor-route__points');
  const note = createNote(true);
  let rows: PointRow[] = [];
  const bounds: Readonly<Record<Axis, Bounds>> = {
    hx: { min: 0, max: nodes.width - 1 },
    hy: { min: 0, max: nodes.height - 1 },
  };
  const pointRow = (at: number): PointRow => {
    const item = element('li', 'editor-route__point');
    const number = element('span', 'editor-route__number');
    write(number, formatMessage(said.point, { number: at + 1 }));
    const axis = (spot: Axis, label: string): Control<Route> & { readonly input: HTMLInputElement } =>
      numberControl<Route>({
        key: `route.${at}.${spot}`,
        label: `${formatMessage(said.point, { number: at + 1 })}, ${label}`,
        read: (route) => route.nodes[at]?.[spot],
        bounds: () => bounds[spot],
        tip: `${words.slots.fields.hint}\n${form.bounds}`,
        note,
        texts: typedTexts(form, 'number'),
        write(value) {
          const held = shown?.nodes[at];
          if (shown === null || held === undefined) return;
          commit(moveRouteNode(deps.script(), shown.id, at, { ...held, [spot]: value }));
        },
      });
    const x = axis('hx', words.slots.fields.x);
    const y = axis('hy', words.slots.fields.y);
    const remove = removeButton(formatMessage(said.remove, { number: at + 1 }), `route.${at}.remove`);
    remove.addEventListener('click', () => {
      if (shown === null) return;
      const edit = removeRouteNode(deps.script(), shown.id, at);
      if (edit.refused !== null) {
        note.say(formatMessage(words.slots.route.short, { count: ROUTE_NODES_MIN }));
        return;
      }
      commit(edit);
      // The cross went with its row: the keyboard stays in the list.
      (rows[Math.min(at, rows.length - 1)]?.remove ?? root).focus();
    });
    const numbers = element('span', 'editor-route__numbers');
    numbers.append(
      field(words.slots.fields.x, x.element, null, createNote()).element,
      field(words.slots.fields.y, y.element, null, createNote()).element,
    );
    item.append(number, numbers, remove);
    return { element: item, controls: [x, y], remove };
  };

  // ---------- its tools ----------
  const show = createShowOnMap(deps.shell);
  const edit = button('on-button');
  write(edit, said.edit);
  setTip(edit, said.editTip);
  edit.addEventListener('click', () => {
    const route = shown;
    if (route === null) return;
    editRoute(
      deps.picks,
      route.id,
      deps.label(route),
      { purpose: formatMessage(said.editBanner, { name: deps.name(route) }), detail: said.editTip },
      { script: deps.script, commit: deps.commit, ended: () => focusBack(edit) },
    );
  });
  const reverse = button('on-button');
  write(reverse, said.reverse);
  setTip(reverse, said.reverseTip);
  reverse.addEventListener('click', () => {
    if (shown !== null) commit(reverseRoute(deps.script(), shown.id));
  });
  const tools = element('div', 'editor-place__tools');
  tools.append(show.element, edit, reverse);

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

  root.append(head.element, offMap, tools, title, list, note.element, uses.element);

  return {
    element: root,
    show(route) {
      shown = route;
      head.show({
        field: own.names.route,
        label: route.label,
        unnamed: own.unnamed.route,
        number: null,
        about: [own.leads.route, own.about],
      });
      setHidden(
        offMap,
        route.nodes.every((node) => onMap(node, nodes)),
      );
      show.set(() => deps.map.showPlace(mapPlaceOf(route, nodes)), deps.label(route));
      write(
        count,
        formatMessage(reading.context.plural(route.nodes.length, said.count), { count: route.nodes.length }),
      );
      if (rows.length !== route.nodes.length) {
        rows = route.nodes.map((_, at) => pointRow(at));
        list.replaceChildren(...rows.map((row) => row.element));
      }
      for (const row of rows) {
        for (const control of row.controls) control.show(route, true);
        row.remove.disabled = route.nodes.length <= ROUTE_NODES_MIN;
      }
      uses.show(route.id, own.unused.route);
    },
    focusName: () => head.focusName(),
    focusChanged(was, route) {
      if (was === undefined || was.label !== route.label) head.focusName();
      else edit.focus();
    },
    focusRule: (rule) => uses.focusRule(rule),
  };
}
