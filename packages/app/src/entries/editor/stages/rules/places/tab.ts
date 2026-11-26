import type { Place, ScriptDocument } from '@open-northland/data/map-format';
import { freeLabel, type MapModel } from '@open-northland/editor/model';
import {
  addPlace,
  labelTaken,
  type PlaceKind,
  placeRefusal,
  type ScriptEdit,
  type ScriptIndex,
  type ThingRefusal,
} from '@open-northland/editor/rules';
import { element, setHidden } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../../i18n/index.js';
import { nodeBounds } from '../../../../../view/picking.js';
import { notBuiltCard } from '../../../shell/panels.js';
import type { GuardedMap, RuleMarks } from '../map-marks.js';
import type { RuleReading } from '../reading.js';
import { placeWhere } from '../slots/entries.js';
import { type MapPickDeps, pickPlace } from '../slots/map-picks.js';
import { computerSeats, computerUsers, rulesNaming, type ThingLine } from '../things/lines.js';
import type { ThingSection } from '../things/lists.js';
import { createThingTab, listChange, type ThingTab } from '../things/tab.js';
import type { UseCandidate } from '../uses.js';
import { createPlaceForm, onMap } from './form.js';

const KINDS: readonly PlaceKind[] = ['point', 'area', 'square'];
const NONE: readonly Place[] = [];

export interface PlacesTabDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** Show this tab, before the keyboard goes into it. */
  readonly reveal: () => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
  /** Show on the Reguły tab the rules that name `candidate`. */
  readonly showUsers: (candidate: UseCandidate) => void;
  readonly map: GuardedMap;
  readonly marks: RuleMarks;
  /** The tab shows `place`, chosen `anew` when another one than before; null for none. */
  readonly shown: (place: Place | null, anew: boolean) => void;
}

/**
 * The „Miejsca” tab (UI.md "Points, areas, groups, recipes"): the points, areas and squares of the main
 * map, each list with its „Dodaj”, which arms the map for the new place and names it in a dialog, and per
 * row the name, where it lies and „14 reguł” or „bez reguł”; the chosen one's form beside them.
 */
export function createPlacesTab(deps: PlacesTabDeps): ThingTab<Place> {
  const { words, model, reading, index } = deps;
  const own = words.rules.places;
  const { slots, things } = words.rules;
  const { values } = words.rules.vocabulary;
  const tag = bcp47Tag();
  const scope = model.main;
  const script = (): ScriptDocument => scope.script;
  const nodes = nodeBounds(scope.terrain);
  const hexes = (count: number): string => formatMessage(pluralForm(count, values.hexes, tag), { count });
  /** A place as running text names it: „„Plaża””, or where it lies. */
  const nameOf = (place: Place): string =>
    place.label === undefined
      ? placeWhere(place, { reading, words: words.rules })
      : formatMessage(values.quoted, { text: place.label });
  const whereOf = (place: Place): string => {
    const at = { x: place.hx, y: place.hy };
    const text =
      place.kind === 'point'
        ? formatMessage(own.where.point, at)
        : place.kind === 'area'
          ? formatMessage(own.where.area, { ...at, range: hexes(place.range) })
          : formatMessage(own.where.square, { ...at, half: hexes(place.half) });
    return onMap(place, nodes) ? text : formatMessage(own.offMap, { where: text });
  };
  /** The places of each kind, read again only when the places are new. */
  let held: ScriptDocument['places'] | null = null;
  let byKind = new Map<PlaceKind, Place[]>();
  const listed = (of: ScriptDocument, kind: PlaceKind): readonly Place[] => {
    if (of.places !== held) {
      held = of.places;
      byKind = new Map();
      for (const place of of.places) {
        const list = byKind.get(place.kind);
        if (list === undefined) byKind.set(place.kind, [place]);
        else list.push(place);
      }
    }
    return byKind.get(kind) ?? NONE;
  };
  const section = (kind: PlaceKind): ThingSection => ({
    ...own.sections[kind],
    add: slots.adds[kind],
    addTip: slots.picks[kind],
  });
  let naming: { close(): void } | null = null;
  /** Why „Dodaj” makes nothing now, in words, or null. */
  const refusalText = (refused: ThingRefusal | null): string | null =>
    refused === null ? null : refused === 'listFull' ? slots.listFull : words.shell.noFreeId;

  return createThingTab<PlaceKind, Place>({ ...deps, script }, (actions) => {
    const detail = element('div', 'editor-thing-detail');
    const intro = notBuiltCard(own.intro.title, own.intro.text).card;
    const form = createPlaceForm({
      words: words.rules,
      reading,
      index,
      script,
      nodes,
      actions,
      commit: deps.commit,
      open: deps.openLine,
      showAll: (place) =>
        deps.showUsers({ referent: place.id, kind: place.kind, name: place.label ?? whereOf(place) }),
      map: deps.map,
      marks: deps.marks,
      name: nameOf,
      label: (place) => place.label ?? placeWhere(place, { reading, words: words.rules }),
    });
    detail.append(intro, form.element);
    const pickDeps: MapPickDeps = {
      words: slots,
      map: deps.map,
      marks: deps.marks,
      nodes,
      scale: deps.scale,
      closeLabel: messages().hud.shell.close,
      taken: (kind, name) => labelTaken(listed(script(), kind), name),
      dialog: (open) => {
        naming = open;
      },
    };

    return {
      kinds: KINDS,
      sections: { point: section('point'), area: section('area'), square: section('square') },
      listed,
      kindOf: (place) => place.kind,
      row(place) {
        const count = rulesNaming(index, place.id);
        return {
          name: place.label ?? own.unnamed[place.kind],
          detail: whereOf(place),
          state:
            count === 0
              ? things.noRules
              : formatMessage(pluralForm(count, words.rules.list.rules, tag), { count }),
        };
      },
      refusal: (of, kind) => refusalText(placeRefusal(of, kind)),
      add(kind, note, made, back) {
        const refused = refusalText(placeRefusal(script(), kind));
        if (refused !== null) {
          note.say(refused);
          return;
        }
        const proposed = freeLabel(listed(script(), kind), (number) =>
          formatMessage(slots.proposedPlaces[kind], { number }),
        );
        let added = false;
        const texts = { purpose: slots.picks[kind], detail: own.addTips[kind], proposed };
        pickPlace(
          pickDeps,
          kind,
          texts,
          (spot, name) => {
            const edit = addPlace(script(), spot, name);
            if (edit.id === null) {
              note.say(edit.refused === 'listFull' ? slots.listFull : words.shell.noFreeId);
              return;
            }
            added = true;
            deps.commit(edit);
            made(edit.id);
          },
          () => {
            if (!added) back();
          },
        );
      },
      detail: {
        element: detail,
        show(place) {
          setHidden(intro, place !== null);
          setHidden(form.element, place === null);
          if (place !== null) form.show(place);
        },
        focusName: () => form.focusName(),
        focusOpened: () => form.focusName(),
        focusChanged: (was, place) => form.focusChanged(was, place),
        focusRule: (rule) => form.focusRule(rule),
      },
      changed: (before, now) => (before.places === now.places ? null : listChange(before.places, now.places)),
      deleting(place) {
        const name = nameOf(place);
        const seats = computerUsers(index, place.id);
        const said = own.deleting;
        return {
          title: formatMessage(said.titles[place.kind], { name }),
          confirm: said.confirms[place.kind],
          deleted: formatMessage(said.deleted[place.kind], { name }),
          lines: said.lines,
          notes:
            seats.length === 0
              ? []
              : [
                  formatMessage(said.computer, {
                    seats: computerSeats(seats, reading.names, words.rules),
                  }),
                ],
        };
      },
      documents: () => [scope.strings, scope.briefing],
      shown: deps.shown,
      dialog: () => naming,
    };
  });
}
