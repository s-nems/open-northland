import type { MapNode } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import { type OwnedUnit, setGathers, setJob, setOwner, setUnitLabel } from '@open-northland/editor/objects';
import { MAX_LABEL_CHARS, type ScriptDocument } from '@open-northland/map-format';
import type { GoodIconPainter } from '../../../../hud/dom/good-art.js';
import { element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../hud/dom/parts/dropdown.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { ShowPlace } from '../../../shell/map/show-on-map.js';
import { noteLine } from '../../../shell/note.js';
import { writeStored } from '../../../shell/stored-text.js';
import type { PlayerChoices } from '../../players/choices.js';
import { buildingName, contentName } from '../../players/view.js';
import { createOwnerChips } from '../inspector/owner-chips.js';
import { type InspectorNotes, inspectorRow, type Section } from '../inspector/parts.js';
import { positionRow } from '../inspector/position-row.js';
import type { OwnerChoice } from '../options/options.js';
import { buildingConditionRow } from './condition.js';
import type { OwnedPlacing } from './placing.js';

type Unit = ScriptDocument['units'][number];

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = {
  label: 'unit.label',
  owner: 'unit.owner',
  level: 'unit.level',
  job: 'unit.job',
  gathers: 'unit.gathers',
  x: 'unit.x',
  y: 'unit.y',
} as const;
/** What a rule sentence quoted in a tip shows in place of its blanks. */
const RULE_GAP = '…';
/** The dropdown entry that frees a gatherer to take whatever his trade gathers; no good's slug is empty. */
const ANY_GOOD = '';

export interface BasicsDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly placing: OwnedPlacing;
  readonly goodIcons: GoodIconPainter;
  /** The players a unit may belong to, by script number. */
  readonly owners: () => readonly OwnerChoice[];
  /** The levels the chain of house record `house` has, from the lowest. */
  readonly houseLevels: (house: string) => readonly number[];
  /** Put `next` in place as one undo step named `step` of `unit`; `placed`, the units it put on a node
   *  they did not hold, show until the world has them. */
  readonly commit: (
    next: ScriptDocument,
    step: 'label' | 'owner' | 'level' | 'condition' | 'job' | 'gathers',
    unit: OwnedUnit,
    placed?: readonly Unit[],
  ) => void;
  /** Move `unit` to node `to` as a drag of it does, asking first where a rule's group holds it; why not
   *  in words, or null once it moved or a question asks first. */
  readonly move: (unit: OwnedUnit, to: MapNode) => string | null;
  readonly showPlace: ShowPlace;
}

/**
 * „Podstawy” of a building, person, vehicle or signpost: the author's label of it, which the game does
 * not read; „Właściciel”, the players' chips, and what the
 * change does to a crew; a building's level and its condition; a person's trade and the good a gatherer
 * is held to; and „Pozycja (hexy)”. A refused move or level says why beside its control.
 */
export function basicsSection(deps: BasicsDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  const own = deps.words.objects.properties;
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
      text = formatMessage(pluralForm(count, own.crewVehicle, bcp47Tag()), { count });
    } else return [];
    const note = noteLine(text);
    note.classList.add('editor-objects__crew');
    return [note];
  }

  /** A wonder's level by the stage it shows, counted from one as the rules count it: its ruin or the start
   *  of its building, its building stages and the finished wonder. */
  function wonderStage(levels: readonly number[], level: number): string {
    const stages = own.wonderStages;
    const at = levels.indexOf(level);
    const stage = at === 0 ? stages.first : at === levels.length - 1 ? stages.finished : stages.building;
    return formatMessage(stages.line, { level: level + 1, stage });
  }

  function levelRow(unit: Extract<OwnedUnit, { kind: 'building' }>): HTMLElement[] {
    const levels = deps.houseLevels(unit.house);
    if (levels.length <= 1) return [];
    const type = deps.choices.houseType(unit.house, unit.level);
    // A wonder keeps its name at every level, which shows its ruin, its building stages or the wonder.
    const wonder = type !== undefined && deps.choices.wonders.some(({ slug }) => slug === type.building);
    const pick = dropdownControl<string>({
      label: own.level,
      className: 'on-res-select',
      entries: levels.map((level) => ({
        id: String(level),
        label: wonder ? wonderStage(levels, level) : buildingName(deps, { house: unit.house, level }),
      })),
      active: String(unit.level),
      onPick(id) {
        const next = { ...unit, level: Number(id) };
        const trial = deps.placing.restand(next);
        if ('refusal' in trial) notes.tell(KEYS.level, formatMessage(own.refused, { reason: trial.refusal }));
        else deps.commit(trial.script, 'level', next, trial.placed);
      },
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.level);
    // The rule that raises or lowers a wonder in the game, as „Skrypty” offers it.
    if (wonder) {
      const rule = formatMessage(deps.words.rules.vocabulary.results.setBuildingLevel, {
        buildings: RULE_GAP,
        level: RULE_GAP,
      });
      setTip(pick.button, formatMessage(own.wonderStages.tip, { rule }));
    }
    return [inspectorRow(own.level, [pick.root, notes.said(KEYS.level)])];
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
    // A monster is a person of the monster's people in its one trade: another trade would make it none.
    const monster = deps.choices.monsters.find(({ tribe, job }) => tribe === unit.tribe && job === unit.job);
    if (monster !== undefined) {
      const value = element('span', 'editor-objects__fixed');
      write(value, monster.name);
      return inspectorRow(own.job, [value]);
    }
    // A person may become one of his people's heroes, as a placed hero may take up a trade.
    const jobs = [...deps.choices.people, ...deps.choices.heroesOf(unit.tribe)];
    const known = jobs.some((job) => job.slug === unit.job);
    const rules = { holds: deps.choices.equipment.holds, takesBody: deps.choices.body.takes };
    const pick = dropdownControl<string>({
      label: own.job,
      className: 'on-res-select',
      entries: [
        ...jobs.map((job) => ({
          id: job.slug,
          label: job.name,
          ...(job.detail === undefined ? {} : { detail: job.detail }),
        })),
        ...(known ? [] : [{ id: unit.job, label: contentName(deps.words, deps.choices, 'job', unit.job) }]),
      ],
      active: unit.job,
      onPick: (job) => deps.commit(setJob(scope.script, unit.id, job, rules), 'job', unit),
    });
    pick.button.setAttribute(KEY_ATTRIBUTE, KEYS.job);
    return inspectorRow(own.job, [pick.root]);
  }

  /** „Zbiera”: the one good a gatherer is held to, or whatever his trade gathers. Shown for a trade the
   *  game holds to a good, and for a person whose map names a good anyway, which says the game passes it
   *  over. */
  function gathersRow(unit: Extract<OwnedUnit, { kind: 'person' }>): HTMLElement[] {
    const goods = unit.job === undefined ? [] : deps.choices.gatherGoods(unit.job);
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
      ...(unit.kind === 'building' ? [...levelRow(unit), ...conditionRow(unit)] : []),
      ...(unit.kind === 'person' ? [jobRow(unit), ...gathersRow(unit)] : []),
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
