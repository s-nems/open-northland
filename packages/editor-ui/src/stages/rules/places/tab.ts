import { freeLabel, type MapScopeModel } from '@open-northland/editor/model';
import {
  addPlace,
  labelTaken,
  type PlaceKind,
  type PlanUse,
  placeRefusal,
  placeSize,
  type ScriptEdit,
  type ScriptIndex,
  type ThingLine,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import { type Place, placeNodes, type ScriptDocument } from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import type { NodeGrid } from '../../../layers/range.js';
import type { GuardedMap, RuleMarks } from '../../../marks/rule-marks.js';
import { shownLabel } from '../../../reading/names.js';
import type { RuleReading } from '../../../reading/reading.js';
import { placeWhere } from '../../../rule-lines/entries.js';
import { type MapPickDeps, pickPlace } from '../../../rule-lines/map-picks.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import { noteCard } from '../../../shell/frame/panels.js';
import { shownMapText } from '../../../shell/map-text.js';
import { THING_GLYPH } from '../kind-glyphs.js';
import type { UseCandidate } from '../list/use-candidates.js';
import type { ThingSection } from '../things/lists.js';
import { createThingTab, listChange, type ThingTab } from '../things/tab.js';
import { createPlaceForm, onMap, type PlaceForm, type PlaceFormDeps } from './form.js';
import { createRouteForm, type RouteForm } from './route-form.js';

const KINDS: readonly PlaceKind[] = ['point', 'area', 'square', 'route'];

export interface PlacesTabDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** A passing note of what a step took away, with „Cofnij”. */
  readonly toastUndo: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** Show this tab, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** The map's lattice, which bounds a position. */
  readonly nodes: NodeGrid;
  /** Bring what `place` covers into view: after it moved or grew. */
  readonly follow: (place: Place) => void;
  /** The tab shows `place`, chosen `anew` when another one than before; null for none. */
  readonly shown: (place: Place | null, anew: boolean) => void;
}

/**
 * The „Miejsca” tab: the points, areas, squares and routes of the main map, each list with its „Dodaj”, which
 * arms the map for the new place and names it in a dialog, and per row the name, where it lies and „14
 * reguł” or „bez reguł”; the chosen one's form beside them.
 */
export function createPlacesTab(deps: PlacesTabDeps): ThingTab<Place> {
  const { words, reading, index } = deps;
  const own = words.rules.places;
  const { slots } = words.rules;
  const { values } = words.rules.vocabulary;
  const { scope } = deps;
  const script = (): ScriptDocument => scope.script;
  const { nodes } = deps;
  /** Where a place lies, as the sentences name a place without a name: „10, 12 (zasięg 5 hexów)”. */
  const whereOf = (place: Place): string => placeWhere(place, { reading, words: words.rules });
  /** A place as running text names it: „„Plaża””, or where it lies. */
  const nameOf = (place: Place): string =>
    place.label === undefined
      ? whereOf(place)
      : formatMessage(values.quoted, { text: shownMapText(place.label) });
  const section = (kind: PlaceKind): ThingSection => ({
    ...own.sections[kind],
    add: { ...own.addMenu[kind], icon: THING_GLYPH[kind] },
  });
  /** The first rule that names a place without a name, and whether others do; its kind when none does. */
  const usedIn = (place: Place): string => {
    const rules = [...new Set(index.usesOf(place.id).flatMap((use) => ('rule' in use ? [use.rule] : [])))];
    const [first] = rules;
    if (first === undefined) return own.unnamed[place.kind];
    return formatMessage(rules.length === 1 ? own.usedIn.one : own.usedIn.more, {
      rule: reading.title(first),
    });
  };
  /** A row: a place by its name over where it lies, or one without a name by where it lies over the rule
   *  that names it, and that it lies off the map. */
  const rowOf = (place: Place) => {
    const detail = place.label === undefined ? usedIn(place) : whereOf(place);
    return {
      name: shownLabel(place.label) ?? whereOf(place),
      detail:
        ('follows' in place && place.follows !== undefined) ||
        placeNodes(place).every((node) => onMap(node, nodes))
          ? detail
          : formatMessage(own.offMap, { where: detail }),
    };
  };
  let naming: { close(): void } | null = null;
  /** Why „Dodaj” of `kind` makes nothing now, in words, or null. */
  const refusalOf = (of: ScriptDocument, kind: PlaceKind): string | null => {
    const refused = placeRefusal(of, kind);
    return refused === null ? null : refusalText(words, refused);
  };

  return createThingTab<PlaceKind, Place>({ ...deps, script }, (actions) => {
    const detail = element('div', 'editor-thing-detail');
    const intro = noteCard(own.intro.title, own.intro.text);
    const pickDeps: MapPickDeps = {
      words: slots,
      map: deps.map,
      marks: deps.marks,
      nodes,
      scale: deps.scale,
      taken: (kind, name) => labelTaken(actions.listed(kind), name),
      dialog: (open) => {
        naming = open;
      },
      toast: deps.toast,
    };
    const formDeps: PlaceFormDeps = {
      words: words.rules,
      shell: words.shell,
      reading,
      index,
      script,
      nodes,
      actions,
      commit: deps.commit,
      open: deps.openLine,
      openPlan: deps.openPlan,
      showAll: (place) =>
        deps.showUsers({
          referent: place.id,
          kind: place.kind,
          name: shownLabel(place.label) ?? whereOf(place),
        }),
      map: deps.map,
      marks: deps.marks,
      name: nameOf,
      follow: deps.follow,
      label: (place) => shownLabel(place.label) ?? whereOf(place),
    };
    const form = createPlaceForm(formDeps);
    const routeForm = createRouteForm({ ...formDeps, picks: pickDeps });
    detail.append(intro, form.element, routeForm.element);
    /** The form of the place shown: a route has one of its own. */
    let routeShown = false;
    const shownForm = (): PlaceForm | RouteForm => (routeShown ? routeForm : form);

    return {
      label: own.intro.title,
      kinds: KINDS,
      sections: {
        point: section('point'),
        area: section('area'),
        square: section('square'),
        route: section('route'),
      },
      sources: (of) => [of.places],
      kindOf: (place) => place.kind,
      row: rowOf,
      refusal: refusalOf,
      add(kind, note, made, back) {
        const refused = refusalOf(script(), kind);
        if (refused !== null) {
          note.say(refused);
          return;
        }
        const proposed = freeLabel(actions.listed(kind), (number) =>
          formatMessage(slots.proposedPlaces[kind], { number }),
        );
        let added = false;
        const texts = { purpose: slots.picks[kind], detail: own.addTips[kind], proposed };
        pickPlace(
          pickDeps,
          kind,
          texts,
          (spot, name, left) => {
            const edit = addPlace(script(), spot, name);
            if (edit.id === null) {
              if (edit.refused !== null) note.say(refusalText(words, edit.refused));
              return false;
            }
            added = true;
            deps.commit(edit);
            // A drawing left for another row keeps that row chosen and the keyboard where it went.
            if (!left) made(edit.id);
            return true;
          },
          () => {
            if (!added) back();
          },
          true,
        );
      },
      detail: {
        element: detail,
        show(place) {
          routeShown = place?.kind === 'route';
          setHidden(intro, place !== null);
          setHidden(form.element, place === null || routeShown);
          setHidden(routeForm.element, !routeShown);
          if (place === null) return;
          if (place.kind === 'route') routeForm.show(place);
          else form.show(place);
        },
        focusName: () => shownForm().focusName(),
        focusOpened: () => shownForm().focusName(),
        focusChanged(was, place) {
          if (place.kind === 'route') {
            const before = was?.kind === 'route' ? was : undefined;
            routeForm.focusChanged(before, place);
            // An undo or redo that changed the route's points brings it into view.
            if (before !== undefined && before.nodes !== place.nodes) deps.follow(place);
            return;
          }
          const before = was?.kind === 'route' ? undefined : was;
          form.focusChanged(before, place);
          // An undo or redo that moved the place or changed its size brings it into view.
          const moved =
            before !== undefined &&
            (before.hx !== place.hx || before.hy !== place.hy || placeSize(before) !== placeSize(place));
          if (moved) deps.follow(place);
        },
        focusRule: (rule) => shownForm().focusRule(rule),
      },
      changed: (before, now) => (before.places === now.places ? null : listChange(before.places, now.places)),
      deleting(place) {
        const name = nameOf(place);
        const said = own.deleting;
        return {
          title: formatMessage(said.titles[place.kind], { name }),
          confirm: said.confirms[place.kind],
          deleted: formatMessage(said.deleted[place.kind], { name }),
          lines: said.lines,
          notes: [],
          computer: said.computer,
        };
      },
      documents: () => [scope.texts, scope.briefing],
      shown: deps.shown,
      dialog: () => naming,
    };
  });
}
