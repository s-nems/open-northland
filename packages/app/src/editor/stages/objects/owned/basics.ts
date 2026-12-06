import {
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  HERO_PROFESSION,
  type MapNode,
  PERSON_STAGES,
  type PersonIdentity,
  type PersonSex,
  type PersonStage,
  peopleOnSeat,
  SOLDIER_PROFESSION,
} from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type BuildingHouse,
  houseText,
  type IdentityOffers,
  type IdentityPick,
  identityOf,
  type OwnedUnit,
  type PeopleChange,
  pickedIdentity,
  setGathers,
  setIdentity,
  setOwner,
  setSpecies,
  setUnitLabel,
  withHouse,
} from '@open-northland/editor/objects';
import { MAX_LABEL_CHARS, type ScriptDocument, seatTribes } from '@open-northland/map-format';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import { type EditorMessages, joinSentences } from '../../../../i18n/editor/index.js';
import { countText, formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { writeStored } from '../../../controls/stored-text.js';
import type { ShowPlace } from '../../../shell/map/show-on-map.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { contentName, monsterName, personName } from '../../../units/names.js';
import { createOwnerChips } from '../inspector/owner-chips.js';
import { type InspectorNotes, inspectorRow, type Section } from '../inspector/parts.js';
import { positionRow } from '../inspector/position-row.js';
import type { OwnerChoice } from '../options/options.js';
import { buildingConditionRow } from './condition.js';
import { LOOK_KEYS, type LookRowsDeps, lookRows } from './look-rows.js';
import type { OwnedPlacing } from './placing.js';

type Unit = ScriptDocument['units'][number];
type Person = Extract<OwnedUnit, { kind: 'person' }>;

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  label: 'unit.label',
  owner: 'unit.owner',
  job: 'unit.job',
  weapon: 'unit.weapon',
  hero: 'unit.hero',
  stage: 'unit.stage',
  sex: 'unit.sex',
  species: 'unit.species',
  gathers: 'unit.gathers',
  x: 'unit.x',
  y: 'unit.y',
} as const;
/** The dropdown entry that frees a gatherer to take whatever his trade gathers; no good's slug is empty. */
const ANY_GOOD = '';
/** The entries of an unarmed soldier, a grown civilian and a man, which no content name is. */
const UNARMED = '';
const GROWN = 'adult';
const MALE = 'male';
/** The stages and sexes in the order their rows list them, eldest first. */
const STAGE_WORDS: readonly (PersonStage | typeof GROWN)[] = [GROWN, ...[...PERSON_STAGES].reverse()];
const SEX_WORDS: readonly (PersonSex | typeof MALE)[] = [MALE, FEMALE_SEX];
/** What a tribe that is no people offers a person. */
const NO_OFFERS: IdentityOffers = { professions: [], weapons: [], unarmed: false, heroes: [], civilians: [] };
const FORMAT_PROFESSIONS: readonly string[] = [CIVILIAN_PROFESSION, SOLDIER_PROFESSION, HERO_PROFESSION];
const isFormatProfession = (
  profession: string,
): profession is typeof CIVILIAN_PROFESSION | typeof SOLDIER_PROFESSION | typeof HERO_PROFESSION =>
  FORMAT_PROFESSIONS.includes(profession);
/** The stage an entry names, a grown one for an entry that names none. */
const stageWord = (id: string): PersonStage | typeof GROWN =>
  STAGE_WORDS.find((stage) => stage === id) ?? GROWN;
const grownOr = (stage: PersonStage | typeof GROWN): PersonStage | undefined =>
  stage === GROWN ? undefined : stage;

export interface BasicsDeps extends LookRowsDeps {
  readonly words: EditorMessages;
  /** Each building set's name by its id. */
  readonly setNames: ReadonlyMap<string, string>;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly placing: OwnedPlacing;
  readonly goodIcons: GoodIconPainter;
  /** The players a unit may belong to, by script number. */
  readonly owners: () => readonly OwnerChoice[];
  /** Put `next` in place as one undo step named `step` of `unit`; `placed`, the units it put on a node
   *  they did not hold, show until the world has them. */
  readonly commit: (
    next: ScriptDocument,
    step: 'label' | 'owner' | 'set' | 'look' | 'stage' | 'condition' | 'job' | 'gathers',
    unit: OwnedUnit,
    placed?: readonly Unit[],
  ) => void;
  /** Move `unit` to node `to` as a drag of it does, asking first where a rule's group holds it; why not
   *  in words, or null once it moved or a question asks first. */
  readonly move: (unit: OwnedUnit, to: MapNode) => string | null;
  readonly showPlace: ShowPlace;
}

/**
 * „Podstawy” of a building, person, monster, vehicle or signpost: the author's label of it, which the
 * game does not read; „Właściciel”, the players' chips, and what the change does to a crew; a building's
 * set, look, stage and condition; who a person is and the good a gatherer is held to, a monster's
 * species; and „Pozycja (hexy)”. A refused move, set, look or stage says why beside its control.
 */
export function basicsSection(deps: BasicsDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  const own = deps.words.objects.properties;
  const { looks } = deps.words.objects;
  const ownerChips = createOwnerChips(deps.words.objects, deps.words.objects.options.owner, KEYS.owner);

  /** The author's label of `unit`: typed and taken on leaving the field, emptied to take it off. */
  function labelRow(unit: OwnedUnit): HTMLElement {
    const held = unit.label ?? '';
    const field = quietTextField(element('input', 'editor-textfield'));
    field.type = 'text';
    field.maxLength = MAX_LABEL_CHARS;
    field.setAttribute('aria-label', own.label);
    field.setAttribute(KEY_ATTRIBUTE, KEYS.label);
    setTip(field, own.labelTip);
    writeStored(field, held);
    field.addEventListener('change', () => {
      try {
        const next = setUnitLabel(scope.script, unit.id, field.value);
        if (next !== scope.script) deps.commit(next, 'label', unit);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        const { nameLong } = deps.words.players.plan.refusals;
        notes.tell(KEYS.label, formatMessage(nameLong, { count: MAX_LABEL_CHARS }));
      }
    });
    field.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || field.value === held) return;
      event.stopPropagation();
      event.preventDefault();
      writeStored(field, held);
      field.select();
    });
    return inspectorRow(own.label, [field, notes.said(KEYS.label)]);
  }

  function ownerRow(unit: OwnedUnit): HTMLElement {
    ownerChips.show(
      deps.owners().map((choice) => ({
        choice,
        checked: choice.seat === unit.seat,
        pick: () => deps.commit(setOwner(scope.script, new Set([unit.id]), choice.seat), 'owner', unit),
      })),
    );
    return inspectorRow(deps.words.objects.options.owner, [ownerChips.element, ...crewNote(unit)]);
  }

  /** What an owner change does to the crew `unit` is in or holds: the game seats in a vehicle only people
   *  of its owner, so the edit leaves out the ties another owner breaks. Nothing without a crew. */
  function crewNote(unit: OwnedUnit): HTMLElement[] {
    let text: string;
    if (unit.kind === 'person' && unit.crews !== undefined) text = own.crewPerson;
    else if (unit.kind === 'vehicle') {
      const count = scope.script.units.filter(
        (each) => each.kind === 'person' && each.crews?.vehicle === unit.id,
      ).length;
      if (count === 0) return [];
      text = countText(own.crewVehicle, count);
    } else return [];
    const note = noteLine(text);
    note.classList.add('editor-objects__crew');
    return [note];
  }

  /** „Zestaw”, the sets with a look of the building's type, and the building's look and stage in its
   *  set. A pick stands the building anew, as its footprint may change; its type, stock and links stay. */
  function lookRowsOf(unit: Extract<OwnedUnit, { kind: 'building' }>): HTMLElement[] {
    const restand = (next: BuildingHouse, step: 'set' | 'look' | 'stage', key: string): void => {
      const stood = withHouse(unit, next);
      const trial = deps.placing.restand(stood);
      if ('refusal' in trial) notes.tell(key, formatMessage(own.refused, { reason: trial.refusal }));
      else deps.commit(trial.script, step, stood, trial.placed);
    };
    const sets = deps.choices.setsWith(unit.houseType);
    const known = sets.some(({ id }) => id === unit.set);
    const setPick = dropdownControl<string>({
      label: looks.set,
      className: 'on-res-select',
      entries: [
        ...sets.map(({ id }) => ({ id, label: deps.setNames.get(id) ?? id })),
        ...(known ? [] : [{ id: unit.set, label: houseText(unit) }]),
      ],
      active: unit.set,
      onPick(set) {
        const next = deps.choices.inSet(unit, set);
        if (next !== undefined) restand(next, 'set', LOOK_KEYS.set);
      },
    });
    setPick.button.setAttribute(KEY_ATTRIBUTE, LOOK_KEYS.set);
    setTip(setPick.button, looks.setTip);
    const setRow = inspectorRow(looks.set, [setPick.root, notes.said(LOOK_KEYS.set)]);
    const rows = lookRows(
      deps,
      unit,
      (next) =>
        next.variant === unit.variant
          ? restand(next, 'stage', LOOK_KEYS.stage)
          : restand(next, 'look', LOOK_KEYS.look),
      inspectorRow,
      { look: notes.said(LOOK_KEYS.look), stage: notes.said(LOOK_KEYS.stage) },
    );
    return [setRow, ...rows];
  }

  function conditionRow(unit: Extract<OwnedUnit, { kind: 'building' }>): HTMLElement[] {
    const row = buildingConditionRow(
      deps,
      [unit],
      deps.words.objects.options.condition,
      () => scope.script,
      (next) => deps.commit(next, 'condition', unit),
    );
    return row === null ? [] : [row];
  }

  /**
   * „Zawód” and, where they apply, „Bohater” of a hero, „Wiek” and „Płeć” of a civilian; a soldier's
   * „Broń” stands in „Wyposażenie”. A man of no people keeps what he is: no pick would write him whole.
   */
  function identityRows(unit: Person): HTMLElement[] {
    const person = personIdentity(deps, unit);
    if (person === null) {
      const value = element('span', 'editor-objects__fixed');
      write(value, own.noPeople);
      return [inspectorRow(own.job, [value, noteLine(own.noPeopleNote)])];
    }
    const { choices } = deps;
    const { held, offers } = person;
    const professionName = (profession: string): string =>
      isFormatProfession(profession)
        ? own.professions[profession]
        : contentName(deps.words, choices, 'job', profession);
    const heroName = (hero: string): string => {
      const job = choices.played.jobOf({ profession: HERO_PROFESSION, hero });
      return job === undefined ? hero : contentName(deps.words, choices, 'job', job);
    };
    const rows: IdentityRow[] = [
      {
        key: KEYS.job,
        label: own.job,
        tip: own.professionTip,
        entries: listed(offers.professions, held.profession, professionName),
        active: held.profession,
        pick: (profession) => ({ profession }),
      },
    ];
    if (held.profession === HERO_PROFESSION && held.hero !== undefined) {
      rows.push({
        key: KEYS.hero,
        label: own.hero,
        tip: own.heroTip,
        entries: listed(offers.heroes, held.hero, heroName),
        active: held.hero,
        pick: (hero) => ({ hero }),
      });
    }
    if (held.profession === CIVILIAN_PROFESSION) {
      const stage = held.stage ?? GROWN;
      const stages = STAGE_WORDS.filter((each) =>
        offers.civilians.some((form) => (form.stage ?? GROWN) === each),
      );
      rows.push({
        key: KEYS.stage,
        label: own.stage,
        tip: own.stageTip,
        entries: listed(stages, stage, (id) => own.stages[stageWord(id)]),
        active: stage,
        pick: (id) => ({ stage: grownOr(stageWord(id)) }),
      });
      const sex = held.sex ?? MALE;
      const sexes = SEX_WORDS.filter((each) =>
        offers.civilians.some((form) => form.stage === held.stage && (form.sex ?? MALE) === each),
      );
      rows.push({
        key: KEYS.sex,
        label: own.sex,
        tip: own.sexTip,
        entries: listed(sexes, sex, (id) => own.sexes[id === FEMALE_SEX ? FEMALE_SEX : MALE]),
        active: sex,
        pick: (id) => ({ sex: id === FEMALE_SEX ? FEMALE_SEX : undefined }),
      });
    }
    return rows.map((row) => identityPicker(deps, notes, unit, person, row));
  }

  /** „Gatunek” of a monster: every species the content has, its other forms among them. A pick keeps
   *  its owner, group, behaviour and body, as one undo step. */
  function speciesRow(unit: Extract<OwnedUnit, { kind: 'monster' }>): HTMLElement {
    const { choices } = deps;
    const known = choices.monsters.some((monster) => monster.species === unit.species);
    const pick = dropdownControl<string>({
      label: own.species,
      className: 'on-res-select',
      entries: [
        ...choices.monsters.map((monster) => ({
          id: monster.species,
          label: monsterName(deps.words, monster),
        })),
        ...(known ? [] : [{ id: unit.species, label: personName(deps.words, choices, unit) }]),
      ],
      active: unit.species,
      onPick(species) {
        const next = setSpecies(scope.script, unit.id, species);
        if (next !== scope.script) deps.commit(next, 'job', unit);
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.species);
    setTip(pick.button, own.speciesTip);
    return inspectorRow(own.species, [pick.root]);
  }

  /** „Zbiera”: the one good a gatherer is held to, or whatever his trade gathers. Shown for a trade the
   *  game holds to a good, and for a person whose map names a good anyway, which says the game passes it
   *  over. */
  function gathersRow(unit: Person): HTMLElement[] {
    const job = deps.choices.jobOf(unit);
    const goods = job === undefined ? [] : deps.choices.gatherGoods(job);
    const held = unit.gathers;
    const ignored = held !== undefined && !goods.some((good) => good.slug === held);
    if (goods.length === 0 && held === undefined) return [];
    const pick = dropdownControl<string>({
      label: own.gathers,
      className: 'on-res-select',
      entries: [
        { id: ANY_GOOD, label: own.gathersAny },
        ...goods.map(({ slug, name }) => ({ id: slug, label: name, goodId: slug })),
        ...(ignored
          ? [{ id: held, label: contentName(deps.words, deps.choices, 'good', held), goodId: held }]
          : []),
      ],
      active: held ?? ANY_GOOD,
      icons: deps.goodIcons,
      onPick: (good) =>
        deps.commit(setGathers(scope.script, unit.id, good === ANY_GOOD ? undefined : good), 'gathers', unit),
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.gathers);
    setTip(pick.button, own.gathersTip);
    return [inspectorRow(own.gathers, [pick.root, ...(ignored ? [noteLine(own.gathersIgnored)] : [])])];
  }

  return (unit) => ({
    id: 'basics',
    title: own.basics,
    rows: [
      labelRow(unit),
      ownerRow(unit),
      ...(unit.kind === 'building' ? [...lookRowsOf(unit), ...conditionRow(unit)] : []),
      ...(unit.kind === 'person' ? [...identityRows(unit), ...gathersRow(unit)] : []),
      ...(unit.kind === 'monster' ? [speciesRow(unit)] : []),
      positionRow({
        words: deps.words,
        terrain: scope.terrain,
        at: unit,
        keys: KEYS,
        move(to) {
          const refusal = deps.move(unit, to);
          if (refusal !== null) notes.tell(KEYS.x, formatMessage(own.refused, { reason: refusal }));
        },
        showPlace: deps.showPlace,
        said: notes.said(KEYS.x),
      }),
    ],
  });
}

/** What one identity row of a person shows and what its pick names. */
interface IdentityRow {
  readonly key: string;
  readonly label: string;
  readonly tip: string;
  readonly entries: readonly { readonly id: string; readonly label: string }[];
  readonly active: string;
  readonly pick: (id: string) => IdentityPick;
}

/** Who `unit` is and what his people offers him; null for a man of no people. */
function personIdentity(
  deps: BasicsDeps,
  unit: Person,
): { readonly held: PersonIdentity; readonly offers: IdentityOffers } | null {
  if (unit.noPeople === true) return null;
  const tribe = peopleOnSeat(unit.tribe, seatTribes(deps.scope.script)(unit.seat));
  return {
    held: identityOf(unit) ?? { profession: unit.profession },
    offers: tribe === undefined ? NO_OFFERS : deps.choices.offersOf(tribe),
  };
}

/** `ids` by name, and `heldId` beside them where the people does not offer it. */
function listed(ids: readonly string[], heldId: string, name: (id: string) => string) {
  return [
    ...ids.map((id) => ({ id, label: name(id) })),
    ...(ids.includes(heldId) ? [] : [{ id: heldId, label: name(heldId) }]),
  ];
}

/** The dropdown of one identity row. A pick is one undo step, which clears what no longer applies and
 *  says what the change took away. */
function identityPicker(
  deps: BasicsDeps,
  notes: InspectorNotes,
  unit: Person,
  { held, offers }: NonNullable<ReturnType<typeof personIdentity>>,
  row: IdentityRow,
): HTMLElement {
  const { choices } = deps;
  const rules = {
    trade: { holds: choices.equipment.holds, takesBody: choices.body.takes, people: choices.played },
    links: choices.linkRules,
    family: choices.familyRules,
    crew: choices.crewRules,
  };
  const pick = dropdownControl<string>({
    label: row.label,
    className: 'on-res-select',
    entries: row.entries,
    active: row.active,
    onPick(id) {
      if (id === row.active) return;
      const identity = pickedIdentity(held, row.pick(id), offers);
      const change = setIdentity(deps.scope.script, unit.id, identity, rules);
      if (change.script === deps.scope.script) return;
      deps.commit(change.script, 'job', unit);
      const dropped = droppedBy(deps.words, change);
      if (dropped !== '') notes.tell(row.key, dropped);
    },
  });
  pick.button.setAttribute(KEY_ATTRIBUTE, row.key);
  setTip(pick.button, row.tip);
  return inspectorRow(row.label, [pick.root, notes.said(row.key)]);
}

/** What a change of a person's identity took away, in sentences; empty where it took nothing. */
function droppedBy(words: EditorMessages, change: PeopleChange): string {
  const said = words.objects.properties.identity;
  return joinSentences(words.shell, [
    change.equipment ? said.droppedEquipment : '',
    change.body ? said.droppedBody : '',
    change.links.length > 0 ? said.droppedLinks : '',
    change.family > 0 ? said.droppedFamily : '',
    change.crew ? said.droppedCrewPlace : '',
  ]);
}

/** „Broń” of a soldier, the weapon the map gives him, which sets his class; the people's weapons are
 *  listed. Null for anyone else. */
export function weaponRow(deps: BasicsDeps, notes: InspectorNotes, unit: Person): HTMLElement | null {
  const person = personIdentity(deps, unit);
  if (person === null || person.held.profession !== SOLDIER_PROFESSION) return null;
  const own = deps.words.objects.properties;
  const { offers, held } = person;
  const weapons = offers.unarmed ? [UNARMED, ...offers.weapons] : offers.weapons;
  const weapon = held.weapon ?? UNARMED;
  const name = (id: string): string =>
    id === UNARMED ? own.unarmed : contentName(deps.words, deps.choices, 'good', id);
  return identityPicker(deps, notes, unit, person, {
    key: KEYS.weapon,
    label: own.weapon,
    tip: own.weaponTip,
    entries: listed(weapons, weapon, name),
    active: weapon,
    pick: (id) => ({ weapon: id === UNARMED ? undefined : id }),
  });
}
