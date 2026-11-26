import type { Group, RuleId, ScriptDocument, Unit } from '@open-northland/data/map-format';
import { emptyGroup, numberTwins, type ScriptEdit, type ScriptIndex } from '@open-northland/editor/rules';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../../../i18n/index.js';
import type { RuleReading } from '../reading.js';
import { type MapPickDeps, pickMembers } from '../slots/map-picks.js';
import { createThingHead } from '../things/head.js';
import {
  computerSeats,
  computerUsers,
  type LineUse,
  lineOf,
  rulesNaming,
  type ThingLine,
} from '../things/lines.js';
import type { ThingActions } from '../things/tab.js';
import { createUsesView } from '../things/uses.js';

export interface GroupFormDeps {
  readonly words: EditorMessages['rules'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  readonly actions: ThingActions;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  readonly open: (line: ThingLine) => void;
  readonly showAll: (group: Group) => void;
  /** What a member pick arms and draws. */
  readonly picks: MapPickDeps;
  /** The placed members of group `group`. */
  readonly members: (group: Group) => readonly Unit[];
  /** A group as running text names it: „„Bjarni””, or its number without a name. */
  readonly name: (group: Group) => string;
}

export interface GroupForm {
  readonly element: HTMLElement;
  show(group: Group): void;
  focusName(): void;
  /** After an undo or redo took `was` to `group`: the keyboard on its name, or on „Wskaż na mapie” when
   *  its members changed. */
  focusChanged(was: Group | undefined, group: Group): void;
  focusRule(rule: RuleId): boolean;
}

/**
 * A group's form (UI.md "Points, areas, groups, recipes"): its name, what a group of its kind is, how
 * many the map places in it, „Wskaż na mapie”, which picks members until Esc, „Usuń wszystkich z grupy”,
 * the rules and computer plans that use it, and under „Dla wprawnych” the number the game knows it by.
 * Each change is one undo step.
 */
export function createGroupForm(deps: GroupFormDeps): GroupForm {
  const { words, reading, index } = deps;
  const own = words.groups;
  const tag = bcp47Tag();
  const root = element('article', 'editor-thing editor-group');
  root.tabIndex = -1;
  let shown: Group | null = null;
  let picking = false;

  const head = createThingHead({
    deleteLabel: words.things.delete,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.actions.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.actions.delete(shown.id);
    },
    home: () => root,
  });
  const lead = element('p', 'editor-note editor-thing__lead');
  const twins = element('p', 'editor-thing__warning');
  const count = element('p', 'editor-group__members');
  const pick = button('on-button on-button--primary');
  write(pick, words.slots.pickMembers);
  const clear = button('on-button');
  write(clear, own.emptyGroup);
  const tools = element('div', 'editor-group__tools');
  tools.append(pick, clear);
  const pickNote = element('p', 'editor-note');
  write(pickNote, own.pickNote);

  pick.addEventListener('click', () => {
    const group = shown;
    if (group === null) return;
    picking = true;
    setAttribute(pick, 'aria-pressed', 'true');
    pickMembers(deps.picks, group, {
      script: deps.script,
      commit: deps.commit,
      toast: deps.toast,
      quoted: deps.name,
      ended: () => {
        picking = false;
        setAttribute(pick, 'aria-pressed', 'false');
        if (root.isConnected) pick.focus();
      },
    });
  });
  clear.addEventListener('click', () => {
    const group = shown;
    if (group === null || deps.members(group).length === 0) return;
    deps.commit(emptyGroup(deps.script(), group.id));
    deps.toast(formatMessage(own.emptied, { group: deps.name(group) }));
    pick.focus();
  });

  const uses = createUsesView({
    words,
    heading: own.usedBy,
    reading,
    open: deps.open,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    home: () => root,
  });
  const computer = element('section', 'editor-thing__waits');
  const computerLine = element('p', '');
  const later = element('p', 'editor-note editor-addon__hint');
  write(later, words.things.computerLater);
  computer.append(computerLine, later);
  const advanced = element('details', 'editor-group__advanced');
  const summary = element('summary', '');
  write(summary, own.advanced);
  const number = element('p', 'editor-note');
  advanced.append(summary, number);

  root.append(head.element, lead, twins, count, tools, pickNote, uses.element, computer, advanced);

  return {
    element: root,
    show(group) {
      shown = group;
      head.show({
        field: own.name,
        label: group.label,
        unnamed: own.unnamed,
        number: null,
        about: own.about,
      });
      write(lead, own.leads[group.kind]);
      const placed = deps.members(group).length;
      write(
        count,
        placed === 0
          ? own.nobody
          : formatMessage(pluralForm(placed, own.members[group.kind], tag), { count: placed }),
      );
      setDisabled(clear, placed === 0);
      setAttribute(pick, 'aria-pressed', String(picking));
      const other = numberTwins(deps.script().groups, group)[0];
      write(
        twins,
        other === undefined
          ? ''
          : formatMessage(own.sharedNumber, { number: group.number, other: deps.name(other) }),
      );
      setHidden(twins, other === undefined);
      const lines = index
        .usesOf(group.id)
        .filter((use): use is LineUse => use.where === 'line')
        .map((use) => lineOf(use));
      uses.show(
        [
          { title: words.things.roles.conditions, lines: lines.filter((line) => line.list === 'conditions') },
          { title: words.things.roles.actions, lines: lines.filter((line) => line.list === 'actions') },
        ],
        rulesNaming(index, group.id),
        own.unused,
      );
      const seats = computerUsers(index, group.id);
      write(computerLine, formatMessage(own.computer, { seats: computerSeats(seats, reading.names, words) }));
      setHidden(computer, seats.length === 0);
      write(number, formatMessage(own.number, { number: group.number }));
    },
    focusName: () => head.focusName(),
    focusChanged(was, group) {
      if (was === undefined || was.label !== group.label) head.focusName();
      else pick.focus();
    },
    focusRule: (rule) => uses.focusRule(rule),
  };
}
