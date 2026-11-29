import type { ScriptDocument } from '@open-northland/data/map-format';
import { ofNoPeople } from '@open-northland/data/map-format';
import type { MapScopeModel } from '@open-northland/editor/model';
import { type LatticeNode, type OwnedUnit, setJob, setOwner } from '@open-northland/editor/objects';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { dropdownControl } from '../../../../../hud/dom/parts/dropdown.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import type { ShowPlace } from '../../../shell/show-on-map.js';
import type { PlayerChoices } from '../../players/choices.js';
import { buildingName, contentName } from '../../players/view.js';
import { createOwnerChips } from '../inspector/owner-chips.js';
import { type InspectorNotes, inspectorNote, inspectorRow, type Section } from '../inspector/parts.js';
import { positionRow } from '../inspector/position-row.js';
import type { OwnerChoice } from '../options.js';
import type { OwnedPlacing } from './placing.js';

type Unit = ScriptDocument['units'][number];

/** The keys of the section's controls, which the keyboard finds again once they are drawn anew. */
const KEYS = { owner: 'unit.owner', level: 'unit.level', job: 'unit.job', x: 'unit.x', y: 'unit.y' } as const;

export interface BasicsDeps {
  readonly words: EditorMessages;
  /** The main map or the sub-map the view shows, whose units the section edits. */
  readonly scope: MapScopeModel;
  readonly choices: PlayerChoices;
  readonly placing: OwnedPlacing;
  /** The players a unit may belong to, by script number. */
  readonly owners: () => readonly OwnerChoice[];
  /** The levels the chain of house record `house` has, from the lowest. */
  readonly houseLevels: (house: string) => readonly number[];
  /** Put `next` in place as one undo step named `step` of `unit`; `placed`, the units it put on a node
   *  they did not hold, show until the world has them. */
  readonly commit: (
    next: ScriptDocument,
    step: 'owner' | 'level' | 'job',
    unit: OwnedUnit,
    placed?: readonly Unit[],
  ) => void;
  /** Move `unit` to node `to` as a drag of it does, asking first where a rule's group holds it; why not
   *  in words, or null once it moved or a question asks first. */
  readonly move: (unit: OwnedUnit, to: LatticeNode) => string | null;
  readonly showPlace: ShowPlace;
}

/**
 * „Podstawy” of a building, person, vehicle or signpost: „Właściciel”, the players' chips, with „20 dzikie”
 * pressed for a converted unit of player 20, which can be given to a player and not back, and what the
 * change does to a crew; a building's level; a person's trade; and „Pozycja (hexy)”. A refused move or
 * level says why beside its control.
 */
export function basicsSection(deps: BasicsDeps, notes: InspectorNotes): Section<OwnedUnit> {
  const { scope } = deps;
  const own = deps.words.objects.properties;
  const ownerChips = createOwnerChips(deps.words.objects, deps.words.objects.options.owner, KEYS.owner);

  function ownerRow(unit: OwnedUnit): HTMLElement {
    ownerChips.show([
      // A converted unit of player 20 shows its owner, which no other unit is offered.
      ...(unit.seat === 'wild' ? [{ choice: { label: own.wild, tip: own.wildTip }, checked: true }] : []),
      ...deps.owners().map((choice) => ({
        choice,
        checked: choice.seat === unit.seat,
        pick: () => deps.commit(setOwner(scope.script, new Set([unit.id]), choice.seat), 'owner', unit),
      })),
    ]);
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
    const note = inspectorNote(text);
    note.classList.add('editor-objects__crew');
    return [note];
  }

  function levelRow(unit: Extract<OwnedUnit, { kind: 'building' }>): HTMLElement[] {
    const levels = deps.houseLevels(unit.house);
    if (levels.length <= 1) return [];
    const pick = dropdownControl<string>({
      label: own.level,
      className: 'on-res-select',
      entries: levels.map((level) => ({
        id: String(level),
        label: buildingName(deps, { house: unit.house, level }),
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
    return [inspectorRow(own.level, [pick.root, notes.said(KEYS.level)])];
  }

  function jobRow(unit: Extract<OwnedUnit, { kind: 'person' }>): HTMLElement {
    // A man of no people has no trade a tribe holds: he keeps his name, as no pick would write him whole.
    if (ofNoPeople(unit.tribe, unit.job)) {
      const value = element('span', 'editor-objects__fixed');
      write(value, own.noPeople);
      return inspectorRow(own.job, [value, inspectorNote(own.noPeopleNote)]);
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

  return (unit) => ({
    id: 'basics',
    title: own.basics,
    rows: [
      ownerRow(unit),
      ...(unit.kind === 'building' ? levelRow(unit) : []),
      ...(unit.kind === 'person' ? [jobRow(unit)] : []),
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
