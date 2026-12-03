import type { MapNode } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import {
  type BuildingHouse,
  houseText,
  type OwnedUnit,
  setGathers,
  setJob,
  setOwner,
  setUnitLabel,
  withHouse,
} from '@open-northland/editor/objects';
import { MAX_LABEL_CHARS, type ScriptDocument, seatTribes } from '@open-northland/map-format';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { countText, formatMessage } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { noteLine } from '../../../controls/note.js';
import { writeStored } from '../../../controls/stored-text.js';
import type { ShowPlace } from '../../../shell/map/show-on-map.js';
import type { PlayerChoices } from '../../../units/choices.js';
import { contentName, personName } from '../../../units/names.js';
import { createOwnerChips } from '../inspector/owner-chips.js';
import { type InspectorNotes, inspectorRow, type Section } from '../inspector/parts.js';
import { positionRow } from '../inspector/position-row.js';
import type { OwnerChoice } from '../options/options.js';
import { buildingConditionRow } from './condition.js';
import { LOOK_KEYS, type LookRowsDeps, lookRows } from './look-rows.js';
import type { OwnedPlacing } from './placing.js';

type Unit = ScriptDocument['units'][number];

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  label: 'unit.label',
  owner: 'unit.owner',
  job: 'unit.job',
  gathers: 'unit.gathers',
  x: 'unit.x',
  y: 'unit.y',
} as const;
/** The dropdown entry that frees a gatherer to take whatever his trade gathers; no good's slug is empty. */
const ANY_GOOD = '';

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
 * set, look, stage and condition; a person's trade and the good a gatherer is held to, a monster's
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

  function jobRow(unit: Extract<OwnedUnit, { kind: 'person' }>): HTMLElement {
    // A man of no people has no trade a tribe holds: he stays one, as no pick would write him whole.
    if (unit.noPeople === true) {
      const value = element('span', 'editor-objects__fixed');
      write(value, own.noPeople);
      return inspectorRow(own.job, [value, noteLine(own.noPeopleNote)]);
    }
    const { choices } = deps;
    // A person may become one of his people's heroes, as a placed hero may take up a trade.
    const tribe = unit.tribe ?? seatTribes(scope.script)(unit.seat);
    const jobs = [...choices.people, ...(tribe === undefined ? [] : choices.heroesOf(tribe))];
    // A trade the content has no job for shows by its profession until another is picked.
    const held = choices.jobOf(unit) ?? unit.profession;
    const known = jobs.some((job) => job.slug === held);
    const rules = { holds: choices.equipment.holds, takesBody: choices.body.takes, people: choices.played };
    const pick = dropdownControl<string>({
      label: own.job,
      className: 'on-res-select',
      entries: [
        ...jobs.map((job) => ({
          id: job.slug,
          label: job.name,
          ...(job.detail === undefined ? {} : { detail: job.detail }),
        })),
        ...(known ? [] : [{ id: held, label: contentName(deps.words, choices, 'job', held) }]),
      ],
      active: held,
      onPick: (job) => deps.commit(setJob(scope.script, unit.id, job, rules), 'job', unit),
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.job);
    return inspectorRow(own.job, [pick.root]);
  }

  /** A monster's species, which no pick changes: its people is picked under „Tożsamość”. */
  function speciesRow(unit: Extract<OwnedUnit, { kind: 'monster' }>): HTMLElement {
    const value = element('span', 'editor-objects__fixed');
    write(value, personName(deps.words, deps.choices, unit));
    return inspectorRow(own.job, [value]);
  }

  /** „Zbiera”: the one good a gatherer is held to, or whatever his trade gathers. Shown for a trade the
   *  game holds to a good, and for a person whose map names a good anyway, which says the game passes it
   *  over. */
  function gathersRow(unit: Extract<OwnedUnit, { kind: 'person' }>): HTMLElement[] {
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
      ...(unit.kind === 'person' ? [jobRow(unit), ...gathersRow(unit)] : []),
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
