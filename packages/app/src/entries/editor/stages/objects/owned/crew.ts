import type { ScriptDocument, UnitId } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  crewOf,
  isOwnedUnit,
  leaveCrew,
  type OwnedUnit,
  seatInCrew,
  setCrewInside,
} from '@open-northland/editor/objects';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { Tile } from '../../../../../view/picking.js';
import type { MapPress } from '../../../shell/armed.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { nodePlace, showOnMapButton } from '../../../shell/map/show-on-map.js';
import type { PlayerChoices } from '../../players/choices.js';
import { type InspectorNotes, inspectorNote, inspectorRow, type SectionView } from '../inspector/parts.js';
import type { ObjectsMap } from '../map.js';
import { ownedOn } from './hit.js';
import type { OwnedNames } from './names.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<OwnedUnit, { kind: 'person' }>;
type Vehicle = Extract<OwnedUnit, { kind: 'vehicle' }>;

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = { add: 'unit.crew.add', remove: 'unit.crew.remove', inside: 'unit.crew.inside' } as const;

export interface CrewDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly choices: Pick<PlayerChoices, 'crewRules'>;
  readonly names: OwnedNames;
  readonly map: Pick<ObjectsMap, 'arm' | 'unitAt' | 'buildingOn' | 'showPlace'>;
  /** Put `next` in place as one undo step of `unit`. */
  readonly commit: (next: ScriptDocument, step: 'crew', unit: OwnedUnit) => void;
  /** Select `unit`, as a click on it would. */
  readonly select: (unit: UnitId) => void;
}

/** The crews of the Obiekty stage's inspector. */
export interface Crew {
  /** A vehicle's „Załoga”, or the vehicle a person crews; null for a unit of no crew. */
  section(unit: OwnedUnit, notes: InspectorNotes): SectionView | null;
  /** Whether „Dodaj…” waits for a click on the map, which no selection then takes. */
  picking(): boolean;
}

/**
 * „Załoga”: for a vehicle the people the map puts on it, each with the button that shows him, the switch
 * „Zaczyna w środku” and the button that takes him off, a line for one the game would leave off, the
 * seats left, and „Dodaj…”, after which a click on a person seats him; for a person the vehicle he
 * crews, which a click selects. Each edit is one undo step; a refused one says why.
 */
export function createCrew(deps: CrewDeps): Crew {
  const { scope, map } = deps;
  const own = deps.words.objects.properties.crew;
  const rules = deps.choices.crewRules;
  let picking = false;
  const refusedText = (reason: keyof typeof own.refusals): string =>
    formatMessage(deps.words.objects.properties.refused, { reason: own.refusals[reason] });

  function insideSwitch(person: Person, key: string): HTMLElement {
    const row = element('label', 'editor-objects__all');
    const caption = element('span', 'editor-objects__switch-name');
    write(caption, own.inside);
    setTip(row, own.insideTip);
    const control = createSwitch(own.inside, own.insideTip, (on) =>
      deps.commit(setCrewInside(scope.script, person.id, on), 'crew', person),
    );
    control.update(person.crews?.inside === true, true);
    control.element.setAttribute(KEY_ATTRIBUTE, key);
    row.append(control.element, caption);
    return row;
  }

  function removeButton(person: Person, label: string, key: string, step: OwnedUnit): HTMLElement {
    const drop = button('on-button editor-objects__link-remove', '×');
    drop.setAttribute('aria-label', formatMessage(own.removeLabel, { name: label }));
    setTip(drop, own.removeTip);
    drop.setAttribute(KEY_ATTRIBUTE, key);
    drop.addEventListener('click', () => deps.commit(leaveCrew(scope.script, person.id), 'crew', step));
    return drop;
  }

  function vehicleSection(vehicle: Vehicle, notes: InspectorNotes): SectionView | null {
    const type = rules.vehicle(vehicle.vehicleType);
    const crew = crewOf(scope.script, vehicle.id, rules);
    if (type === undefined && crew.length === 0) return null;
    const rows: HTMLElement[] = [];
    if (crew.length === 0) rows.push(inspectorNote(own.none));
    for (const [at, { person, refused }] of crew.entries()) {
      const label = deps.names.unitName(person);
      const line = element('div', 'editor-objects__linked');
      const name = element('span', 'editor-objects__link-name');
      write(name, label);
      line.append(
        name,
        showOnMapButton(deps.words.shell, () => map.showPlace(nodePlace(person.hx, person.hy)), label),
        removeButton(person, label, `${KEYS.remove}.${at}`, vehicle),
      );
      const member = element('div', 'editor-inspector__member');
      member.append(
        line,
        refused === null
          ? insideSwitch(person, `${KEYS.inside}.${at}`)
          : inspectorNote(formatMessage(own.ignored, { reason: own.refusals[refused] })),
      );
      rows.push(member);
    }
    if (type !== undefined) {
      const seated = crew.filter((member) => member.refused === null).length;
      rows.push(inspectorNote(formatMessage(own.seats, { count: seated, most: type.seats })));
      const add = button('on-button');
      write(add, own.add);
      setTip(add, own.addTip);
      add.setAttribute(KEY_ATTRIBUTE, KEYS.add);
      add.addEventListener('click', () => pickPerson(vehicle, notes));
      const actions = element('div', 'editor-objects__link-actions');
      actions.append(add);
      rows.push(actions, notes.said(KEYS.add));
    }
    return { id: 'crew', title: own.title, count: crew.length, rows };
  }

  function personSection(person: Person): SectionView | null {
    if (person.crews === undefined) return null;
    const found = scope.script.units.find((unit) => unit.id === person.crews?.vehicle);
    const vehicle = found !== undefined && isOwnedUnit(found) ? found : undefined;
    const member =
      vehicle === undefined
        ? undefined
        : crewOf(scope.script, vehicle.id, rules).find((each) => each.person.id === person.id);
    const label = vehicle === undefined ? own.gone : deps.names.unitName(vehicle);
    const line = element('div', 'editor-objects__linked');
    if (vehicle === undefined) line.append(inspectorNote(label));
    else {
      // The vehicle's name is the way to its own inspector.
      const link = button('editor-objects__link editor-objects__link-name');
      write(link, label);
      setTip(link, own.openVehicle);
      link.setAttribute(KEY_ATTRIBUTE, 'unit.crew.vehicle');
      link.addEventListener('click', () => deps.select(vehicle.id));
      line.append(
        link,
        showOnMapButton(deps.words.shell, () => map.showPlace(nodePlace(vehicle.hx, vehicle.hy)), label),
      );
    }
    line.append(removeButton(person, label, KEYS.remove, person));
    const refused = member?.refused ?? (vehicle === undefined ? 'notVehicle' : null);
    return {
      id: 'crew',
      title: own.title,
      rows: [
        inspectorRow(own.vehicle, [
          line,
          refused === null
            ? insideSwitch(person, KEYS.inside)
            : inspectorNote(formatMessage(own.ignored, { reason: own.refusals[refused] })),
        ]),
      ],
    };
  }

  /** „Dodaj…”: the next click on a person seats him on `vehicle`. */
  function pickPerson(vehicle: Vehicle, notes: InspectorNotes): void {
    const take = (at: Tile, press: MapPress | null): void => {
      picking = false;
      const drawn = press === null ? null : map.unitAt(press.clientX, press.clientY);
      const under: Unit | null | undefined =
        drawn === null ? null : scope.script.units.find((unit) => unit.id === drawn);
      const picked = under?.kind === 'person' ? under : ownedOn(scope, map, at.col, at.row);
      if (picked?.kind !== 'person') {
        notes.tell(KEYS.add, deps.words.objects.properties.links.noPerson);
        return;
      }
      const change = seatInCrew(scope.script, picked.id, vehicle.id, rules);
      if ('refused' in change) notes.tell(KEYS.add, refusedText(change.refused));
      else if (change.script !== scope.script) deps.commit(change.script, 'crew', vehicle);
    };
    picking = true;
    map.arm({
      purpose: formatMessage(own.banner, { vehicle: deps.names.unitName(vehicle) }),
      mouse: deps.words.objects.properties.links.mice.person,
      drag: null,
      stays: false,
      picked: (at, _size, press) => take(at, press),
      enter: (at) => take(at, null),
      // The Esc that cancels the pick reaches the selection's own keys after it: it waits a task, so that
      // Esc does not also let the selection go.
      cancelled: () => {
        setTimeout(() => {
          picking = false;
        });
      },
    });
  }

  return {
    picking: () => picking,
    section(unit, notes) {
      if (unit.kind === 'vehicle') return vehicleSection(unit, notes);
      if (unit.kind === 'person') return personSection(unit);
      return null;
    },
  };
}
