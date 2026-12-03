import { freeLabel, type MapScopeModel } from '@open-northland/editor/model';
import { heldAt, pairOfFigure } from '@open-northland/editor/objects';
import {
  type EquipmentEdit,
  equipmentOf,
  equipmentShared,
  equipPeople,
  equippedWith,
  groupText,
  outfitOf,
  ownEquipmentGroup,
  ownGroups,
  type PeopleLine,
  peopleGroup,
  placedGoods,
  type ScriptEdit,
} from '@open-northland/editor/rules';
import type { Rule, RuleId, ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { noteLine } from '../../../controls/note.js';
import type { ContentChoices } from '../../../reading/choices.js';
import type { RuleReading } from '../../../reading/reading.js';
import { refusalText } from '../../../rule-lines/thing-refusal.js';
import {
  EQUIPMENT_CATEGORIES,
  type EquipmentContent,
  type EquipmentHolder,
  equipmentBlock,
} from '../../objects/owned/equipment.js';
import { wide } from './makers.js';

/** Whether people of trade `job` may hold any good the equipment block offers. */
export function holdsEquipment(content: EquipmentContent, job: string): boolean {
  return EQUIPMENT_CATEGORIES.some((slot) => content.choices.equipment.held(job, slot).length > 0);
}

export interface EquipmentMenuDeps {
  readonly words: EditorMessages;
  readonly scope: MapScopeModel;
  readonly reading: RuleReading;
  readonly choices: ContentChoices;
  readonly equipment: EquipmentContent;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
}

/** Where the line that gives people stands: its rule and its index in the actions. */
export interface PeopleAt {
  readonly rule: RuleId;
  readonly index: number;
}

/** The name of a new group of people that equipment needs: the next number of the groups named as the
 *  editor names them, „Posiłki 3”. */
export function equipmentGroupLabel(words: EditorMessages, script: ScriptDocument): string {
  const groupLabel = (number: number | string) =>
    formatMessage(words.rules.slots.equipment.group, { number });
  const stem = groupLabel('').trim();
  const kin = script.groups.filter((group) => group.kind === 'people' && group.label?.includes(stem));
  return freeLabel(kin, groupLabel);
}

/**
 * The popover of the equipment of `line`, the line that gives people at `at` in `rule`: the Obiekty
 * stage's block for its job, each pick writing the equip lines after it, as one step, and the goods its
 * lines give that no place of the block takes; how a line of no group gets one. A line of a shared group
 * says the goods would reach everyone of it and offers „Osobna grupa” instead. `written` hears of each
 * edit committed.
 */
export function equipmentParts(
  deps: EquipmentMenuDeps,
  rule: Rule,
  at: PeopleAt,
  line: PeopleLine,
  written: () => void,
): HTMLElement[] {
  const { figure, seat } = line;
  const { names } = deps.reading;
  const own = typeof seat === 'number' ? names.seatTribe(seat) : undefined;
  const job = figure === null ? undefined : pairOfFigure(figure, own, names.people)?.job;
  if (job === undefined) return [];
  const said = deps.words.rules.slots.equipment;
  const script = () => deps.scope.script;
  const label = equipmentGroupLabel(deps.words, script());
  const quoted = (text: string) => formatMessage(deps.words.rules.vocabulary.values.quoted, { text });
  const group = peopleGroup(line);
  const groupName = group === null ? '' : groupText(group, deps.reading.context);
  const commit = (edit: EquipmentEdit): void => {
    if (edit.refused !== null) {
      deps.toast(
        edit.refused === 'shared'
          ? formatMessage(said.shared, { group: groupName })
          : refusalText(deps.words, edit.refused),
      );
      return;
    }
    deps.commit(edit);
    written();
  };
  if (group !== null && equipmentShared(script(), at.rule, at.index)) {
    return [
      noteLine(formatMessage(said.shared, { group: groupName })),
      wide(said.separate, () => commit(ownEquipmentGroup(script(), at.rule, at.index, label))),
      noteLine(formatMessage(said.separateNote, { name: quoted(label), group: groupName })),
    ];
  }
  const { equipSlot } = deps.choices;
  const goods = equipmentOf(rule.actions, at.index, ownGroups(script()));
  const outfit = outfitOf(goods, equipSlot);
  const give = (next: readonly string[]) => commit(equipPeople(script(), at.rule, at.index, next, label));
  const holder: EquipmentHolder = {
    jobs: [job],
    held: (place) => ({ kind: 'same', good: heldAt(outfit.equipment, place) }),
    carried: outfit.equipment?.misc?.length ?? 0,
    empty: deps.words.objects.properties.equipment.nothing,
    pick: (place, good) => give(equippedWith(goods, place, good, equipSlot)),
  };
  const parts = equipmentBlock({ words: deps.words, ...deps.equipment }, holder, { titled: false });
  if (goods.length > 0) parts.push(wide(deps.words.rules.slots.leaveOut, () => give([])));
  if (outfit.others.length > 0) {
    const names = outfit.others.map((good) => deps.reading.names.content('good', good));
    parts.push(
      noteLine(formatMessage(said.others, { goods: names.join(deps.words.rules.vocabulary.values.list) })),
      wide(said.dropOthers, () => give(placedGoods(goods, equipSlot))),
    );
  }
  if (group === null) parts.push(noteLine(formatMessage(said.newGroup, { name: quoted(label) })));
  return parts;
}
