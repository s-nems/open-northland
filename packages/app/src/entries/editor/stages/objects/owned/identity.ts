import type { Language } from '@open-northland/data';
import {
  type GroupId,
  ofNoPeople,
  type ScriptDocument,
  type TextId,
  type UnitId,
} from '@open-northland/data/map-format';
import type { DocumentSwap } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  nameShares,
  type OwnedUnit,
  ownName,
  type PeopleChange,
  type PersonNameEdit,
  personName,
  removePersonName,
  setPeople,
  setPersonName,
  withoutLostCrews,
  withVehicleType,
} from '@open-northland/editor/objects';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { type DropdownEntry, dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { type EditorMessages, joinSentences } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { writeStored } from '../../../shell/stored-text.js';
import type { NamedSlug, PlayerChoices } from '../../players/choices.js';
import { contentName } from '../../players/view.js';
import { createSharedTextLine } from '../../rules/shared-text.js';
import {
  type InspectorNotes,
  inspectorLine,
  inspectorNote,
  inspectorRow,
  type Section,
} from '../inspector/parts.js';
import type { OwnedNames } from './names.js';
import type { OwnedPlacing } from './placing.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<OwnedUnit, { kind: 'person' }>;
type Vehicle = Extract<OwnedUnit, { kind: 'vehicle' }>;

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  name: 'unit.name',
  remove: 'unit.name.remove',
  texts: 'unit.name.texts',
  people: 'unit.people',
  vehicle: 'unit.vehicle',
} as const;

export interface IdentityDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly names: OwnedNames;
  /** The languages the map's texts are written in. */
  readonly languages: () => readonly Language[];
  /** Put `swaps` in place as one undo step named `step` of `unit`. */
  readonly commitSwaps: (swaps: readonly DocumentSwap[], step: 'name', unit: OwnedUnit) => void;
  /** Open text `text`'s row in Teksty i pliki, where its other languages are written. */
  readonly openText: (text: TextId) => void;
  readonly choices: PlayerChoices;
  readonly placing: Pick<OwnedPlacing, 'restand'>;
  /** The vehicle types „Postaw” offers, by the game's name. */
  readonly vehicles: readonly NamedSlug[];
  /** Put `next` in place as one undo step named `step` of `unit`; `placed`, the units it put on a node
   *  they did not hold, show until the world has them. */
  readonly commit: (
    next: ScriptDocument,
    step: 'people' | 'kind',
    unit: OwnedUnit,
    placed?: readonly Unit[],
  ) => void;
}

/** The name the game shows at `unit` of `scope`, read in `language`; null for a unit without one. */
export function givenName(scope: MapScopeModel, unit: OwnedUnit, language: Language): string | null {
  if (unit.kind !== 'person') return null;
  const name = personName(scope.script, unit.id);
  if (name?.kind !== 'named') return null;
  return localizedMapText(scope.strings.texts[name.text], language) ?? null;
}

/** `names` calling a person of `scope` by the name the game gives him, in `language`, where he has one. */
export function withGivenNames(
  names: OwnedNames,
  scope: MapScopeModel,
  language: () => Language,
): OwnedNames {
  return { ...names, unitName: (unit) => givenName(scope, unit, language()) ?? names.unitName(unit) };
}

/** How the editor calls unit `id` of `scope`: a person by his name in `language` where he has one,
 *  else as `names` calls what it is. */
export function unitCalled(scope: MapScopeModel, names: OwnedNames, language: Language, id: UnitId): string {
  const unit = scope.script.units.find((each) => each.id === id);
  if (unit === undefined || unit.kind === 'animal') return id;
  return givenName(scope, unit, language) ?? names.unitName(unit);
}

/**
 * „Tożsamość” of a placed person or vehicle. A person's „Imię”, the name the game shows at him, written in
 * the map's required language with Enter or as the field is left, Esc putting back what the map holds; ×
 * or an emptied field removes it. Under it the translations it lacks with the way to them in Teksty i
 * pliki, and a text other places share, with „Użyj osobnego tekstu”. Original behavior: the first person
 * of a group's number carries the group's name, so another of the group can have none, which the row says
 * instead. A person's „Lud” and a vehicle's „Rodzaj” offer what „Postaw” places; the unit stays where it
 * is with all that still holds, and the row says what went.
 */
export function identitySection(deps: IdentityDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const own = deps.words.objects.properties.identity;
  const { scope } = deps;
  const required = (): Language => deps.model.meta.language;

  /** The groups a name of this session made, by scope, which taking the name away takes with it; a group
   *  the map had stays. */
  const made = new Set<string>();
  const madeKey = (group: string): string => `${scope.subMap ?? ''}\u0000${group}`;
  const madeHere = (): ReadonlySet<GroupId> =>
    new Set(scope.script.groups.flatMap((group) => (made.has(madeKey(group.id)) ? [group.id] : [])));
  const commit = (unit: OwnedUnit, edit: PersonNameEdit): void => {
    if (edit.made !== null) made.add(madeKey(edit.made));
    if (edit.refused !== null)
      notes.tell(KEYS.name, edit.refused === 'listFull' ? own.groupsFull : deps.words.shell.noFreeId);
    else deps.commitSwaps(edit.swaps, 'name', unit);
  };

  const called = (id: UnitId): string => unitCalled(scope, deps.names, required(), id);

  function nameRow(person: Person): HTMLElement | null {
    const name = personName(scope.script, person.id);
    if (name === null) return null;
    const caption = formatMessage(own.name, { language: bcp47Tag(required()).toUpperCase() });
    if (name.kind === 'second')
      return inspectorRow(caption, [inspectorNote(formatMessage(own.second, { first: called(name.first) }))]);
    const record = name.kind === 'named' ? scope.strings.texts[name.text] : undefined;
    const written = record?.[required()] ?? '';
    const field = quietTextField(element('input', 'editor-textfield'));
    field.type = 'text';
    field.setAttribute('aria-label', caption);
    field.setAttribute(KEY_ATTRIBUTE, KEYS.name);
    setTip(field, own.nameTip);
    // A name the map holds in other languages only shows as the player would read it.
    field.placeholder = (written === '' ? localizedMapText(record, required()) : undefined) ?? own.noName;
    writeStored(field, written);
    /** Set once × took the name: the field, taken off as the section is drawn anew, writes nothing. */
    let removed = false;
    field.addEventListener('change', () => {
      if (!removed)
        commit(person, setPersonName(deps.model, scope.subMap, person.id, field.value, madeHere()));
    });
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || field.value === written) return;
      event.stopPropagation();
      event.preventDefault();
      writeStored(field, written);
      field.select();
    });
    const parts: HTMLElement[] = [field];
    if (name.kind === 'named') {
      const drop = button('on-button editor-objects__link-remove', '×');
      drop.setAttribute('aria-label', own.removeName);
      setTip(drop, own.removeNameTip);
      drop.setAttribute(KEY_ATTRIBUTE, KEYS.remove);
      // The field keeps the keyboard, so a name typed and not taken yet is not written before it goes.
      drop.addEventListener('mousedown', (event) => event.preventDefault());
      drop.addEventListener('click', () => {
        removed = true;
        commit(person, removePersonName(deps.model, scope.subMap, person.id, madeHere()));
      });
      parts.push(drop);
    }
    const line = inspectorLine(...parts);
    line.classList.add('editor-inspector__line--fill');
    const rows: HTMLElement[] = [line, notes.said(KEYS.name)];
    if (name.kind === 'named') rows.push(...translations(person, name.text), ...shared(person));
    return inspectorRow(caption, rows);
  }

  /** The languages of the map the name lacks, and the way to them in Teksty i pliki; nothing on a map
   *  of one language. */
  function translations(person: Person, text: TextId): HTMLElement[] {
    const others = deps.languages().filter((language) => language !== required());
    if (others.length === 0) return [];
    const record = scope.strings.texts[text] ?? {};
    const missing = others.filter((language) => record[language] === undefined);
    const line = element('p', 'editor-note');
    if (missing.length > 0) {
      const names = messages().mainMenu.settings.languageNames;
      const list = missing.map((language) => names[language]).join(own.joint);
      line.append(`${formatMessage(own.missing, { languages: list })} `);
    }
    const open = button('editor-link');
    write(open, own.translate);
    open.setAttribute(KEY_ATTRIBUTE, KEYS.texts);
    open.addEventListener('click', () => {
      const now = personName(scope.script, person.id);
      if (now?.kind === 'named') deps.openText(now.text);
    });
    line.append(open);
    return [line];
  }

  /** The line saying other places show the same text, with the copy of its own. */
  function shared(person: Person): HTMLElement[] {
    const places = nameShares(deps.model, scope.subMap, person.id);
    if (places < 2) return [];
    const line = createSharedTextLine(deps.words.rules.opened.shared, () =>
      commit(person, ownName(deps.model, scope.subMap, person.id)),
    );
    line.show(places);
    return [line.element];
  }

  const { choices } = deps;
  /** Every trade a people may take up, which a people that lacks it does not offer. */
  let peoplesTrades: ReadonlySet<string> | null = null;
  const jobName = (job: string): string => contentName(deps.words, choices, 'job', job);

  /** The trade a person of trade `job` has as one of people `tribe`: a monster's one trade, else his own
   *  where „Postaw” offers it for that people, else the grown life stage of his sex. */
  function jobAs(job: string, tribe: string): string {
    const monster = choices.monsters.find((each) => each.tribe === tribe);
    if (monster !== undefined) return monster.job;
    if (choices.lifeStages.some((stage) => stage.slug === job)) return job;
    if (choices.heroesOf(tribe).some((hero) => hero.slug === job)) return job;
    peoplesTrades ??= new Set(
      choices.tribes.flatMap((each) => choices.bansOf(each.slug).job.map(({ slug }) => slug)),
    );
    const own = choices.bansOf(tribe).job.some(({ slug }) => slug === job);
    if (choices.people.some(({ slug }) => slug === job) && (own || !peoplesTrades.has(job))) return job;
    const female = choices.familyRules.person(job)?.female === true;
    const grown = choices.lifeStages.find(({ slug }) => {
      const role = choices.familyRules.person(slug);
      return role?.grown === true && role.female === female;
    });
    return grown?.slug ?? job;
  }

  /** What a change of people `tribe` took away, in sentences; empty where it took nothing. A monster is
   *  named as „Postaw” names it, not by its trade. */
  function dropsOf(person: Person, tribe: string, change: PeopleChange): string {
    const monster = choices.monsters.find((each) => each.tribe === tribe);
    return joinSentences(deps.words.shell, [
      change.job === null
        ? ''
        : formatMessage(own.droppedJob, {
            from: jobName(person.job),
            to: monster?.name ?? jobName(change.job),
          }),
      change.equipment ? own.droppedEquipment : '',
      change.body ? own.droppedBody : '',
      change.links.length > 0 ? own.droppedLinks : '',
      change.family > 0 ? own.droppedFamily : '',
      change.crew ? own.droppedCrewPlace : '',
    ]);
  }

  /** „Lud”: the peoples and the monsters „Postaw” places a person of; a man of no people keeps his. */
  function peopleRow(person: Person): HTMLElement {
    if (ofNoPeople(person.tribe, person.job)) {
      const value = element('span', 'editor-objects__fixed');
      write(value, deps.words.objects.properties.noPeople);
      return inspectorRow(own.people, [value]);
    }
    const monsters = [...new Map(choices.monsters.map((each) => [each.tribe, each])).values()];
    const entries: DropdownEntry<string>[] = [
      ...choices.tribes.map(({ slug, name }) => ({ id: slug, label: name })),
      ...(monsters.length === 0
        ? []
        : [
            { group: own.monsters, choices: monsters.map(({ tribe, name }) => ({ id: tribe, label: name })) },
          ]),
    ];
    const known =
      choices.tribes.some(({ slug }) => slug === person.tribe) ||
      monsters.some(({ tribe }) => tribe === person.tribe);
    if (!known)
      entries.push({ id: person.tribe, label: contentName(deps.words, choices, 'tribe', person.tribe) });
    const pick = dropdownControl<string>({
      label: own.people,
      className: 'on-res-select',
      entries,
      active: person.tribe,
      onPick(tribe) {
        const change = setPeople(scope.script, person.id, tribe, jobAs(person.job, tribe), {
          trade: { holds: choices.equipment.holds, takesBody: choices.body.takes },
          links: choices.linkRules,
          family: choices.familyRules,
          crew: choices.crewRules,
        });
        if (change.script === scope.script) return;
        deps.commit(change.script, 'people', person);
        const dropped = dropsOf(person, tribe, change);
        if (dropped !== '') notes.tell(KEYS.people, dropped);
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.people);
    setTip(pick.button, own.peopleTip);
    return inspectorRow(own.people, [pick.root, notes.said(KEYS.people)]);
  }

  /** „Rodzaj”: the vehicle types „Postaw” places; a ship stays on water and a land vehicle on land. */
  function vehicleRow(vehicle: Vehicle): HTMLElement {
    const entries = deps.vehicles.map(({ slug, name }) => ({ id: slug, label: name }));
    if (!deps.vehicles.some(({ slug }) => slug === vehicle.vehicle))
      entries.push({ id: vehicle.vehicle, label: deps.names.unitName(vehicle) });
    const pick = dropdownControl<string>({
      label: own.vehicle,
      className: 'on-res-select',
      entries,
      active: vehicle.vehicle,
      onPick(type) {
        if (type === vehicle.vehicle) return;
        const { unit, dropped } = withVehicleType(vehicle, type, choices.cargo(type));
        const trial = deps.placing.restand(unit);
        if ('refusal' in trial) {
          notes.tell(
            KEYS.vehicle,
            formatMessage(deps.words.objects.properties.refused, { reason: trial.refusal }),
          );
          return;
        }
        const crews = withoutLostCrews(scope.script, trial.script, choices.crewRules);
        deps.commit(crews.script, 'kind', unit, trial.placed);
        const goods = dropped.map(({ good, count }) =>
          formatMessage(own.goodCount, { good: contentName(deps.words, choices, 'good', good), count }),
        );
        const said = joinSentences(deps.words.shell, [
          goods.length === 0 ? '' : formatMessage(own.droppedCargo, { goods: goods.join(own.joint) }),
          crews.lost.length === 0
            ? ''
            : formatMessage(own.droppedCrew, { people: crews.lost.map(called).join(own.joint) }),
        ]);
        if (said !== '') notes.tell(KEYS.vehicle, said);
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.vehicle);
    setTip(pick.button, own.vehicleTip);
    return inspectorRow(own.vehicle, [pick.root, notes.said(KEYS.vehicle)]);
  }

  return (unit) => {
    if (unit.kind === 'vehicle') return { id: 'identity', title: own.title, rows: [vehicleRow(unit)] };
    if (unit.kind !== 'person') return null;
    const name = nameRow(unit);
    return { id: 'identity', title: own.title, rows: [...(name === null ? [] : [name]), peopleRow(unit)] };
  };
}
