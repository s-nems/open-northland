import type { Rule, RuleId } from '@open-northland/data/map-format';
import { freeLabel, type MapScopeModel } from '@open-northland/editor/model';
import { equipmentWith, heldAt } from '@open-northland/editor/objects';
import {
  type EquipmentEdit,
  equipmentOf,
  equipmentShared,
  equipPeople,
  groupText,
  type Outfit,
  outfitGoods,
  outfitOf,
  ownEquipmentGroup,
  type PeopleLine,
  type ScriptEdit,
} from '@open-northland/editor/rules';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import {
  EQUIPMENT_CATEGORIES,
  type EquipmentContent,
  type EquipmentHolder,
  equipmentBlock,
} from '../../objects/owned/equipment.js';
import type { ContentChoices } from '../addons/choices.js';
import type { RuleReading } from '../reading.js';
import { refusalText } from '../things/tab.js';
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

const note = (text: string): HTMLElement => {
  const line = element('p', 'editor-note');
  write(line, text);
  return line;
};

/**
 * The popover of the equipment of `line`, the line that gives people at `at` in `rule`: the Obiekty
 * stage's block for its job, each pick writing the equip lines after it, as one step; how a line of
 * no group gets one, or that the goods reach everyone of the group it shares, with „Osobna grupa”; and
 * the goods its lines give that no place of the block takes. `written` hears of each edit committed.
 */
export function equipmentParts(
  deps: EquipmentMenuDeps,
  rule: Rule,
  at: PeopleAt,
  line: PeopleLine,
  written: () => void,
): HTMLElement[] {
  const { job } = line;
  if (job === null) return [];
  const said = deps.words.rules.slots.equipment;
  const script = () => deps.scope.script;
  const outfit: Outfit = outfitOf(equipmentOf(rule.actions, at.index), deps.choices.equipSlot);
  // The new group takes the next number of the groups named as the editor names them.
  const named = (number: number | string) => formatMessage(said.group, { number });
  const stem = named('').trim();
  const kin = script().groups.filter((group) => group.kind === 'people' && group.label?.includes(stem));
  const label = freeLabel(kin, named);
  const quoted = (text: string) => formatMessage(deps.words.rules.vocabulary.values.quoted, { text });
  const commit = (edit: EquipmentEdit): void => {
    if (edit.refused !== null) {
      deps.toast(refusalText(deps.words, edit.refused));
      return;
    }
    deps.commit(edit);
    written();
  };
  const give = (next: Outfit) => commit(equipPeople(script(), at.rule, at.index, outfitGoods(next), label));
  const holder: EquipmentHolder = {
    jobs: [job],
    held: (place) => ({ kind: 'same', good: heldAt(outfit.equipment, place) }),
    carried: outfit.equipment?.misc?.length ?? 0,
    empty: deps.words.objects.properties.equipment.nothing,
    pick: (place, good) => give({ ...outfit, equipment: equipmentWith(outfit.equipment, place, good) }),
  };
  const parts = equipmentBlock({ words: deps.words, ...deps.equipment }, holder, { titled: false });
  if (outfit.equipment !== undefined || outfit.others.length > 0)
    parts.push(wide(deps.words.rules.slots.leaveOut, () => give({ equipment: undefined, others: [] })));
  if (outfit.others.length > 0) {
    const names = outfit.others.map((good) => deps.reading.names.content('good', good));
    parts.push(
      note(formatMessage(said.others, { goods: names.join(deps.words.rules.vocabulary.values.list) })),
      wide(said.dropOthers, () => give({ ...outfit, others: [] })),
    );
  }
  const group = line.people;
  if (group === null || group === 'untagged') {
    parts.push(note(formatMessage(said.newGroup, { name: quoted(label) })));
  } else if (equipmentShared(script(), at.rule, at.index)) {
    const named = groupText(group, deps.reading.context);
    parts.push(
      note(formatMessage(said.shared, { group: named })),
      wide(said.separate, () => commit(ownEquipmentGroup(script(), at.rule, at.index, label))),
      note(formatMessage(said.separateNote, { name: quoted(label), group: named })),
    );
  }
  return parts;
}
