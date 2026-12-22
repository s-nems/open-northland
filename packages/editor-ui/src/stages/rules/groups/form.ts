import {
  emptyGroup,
  type PlanUse,
  rulesNaming,
  type ScriptEdit,
  type ScriptIndex,
  setPerSeat,
  type ThingLine,
} from '@open-northland/editor/rules';
import { bcp47Tag, countText, formatMessage } from '@open-northland/i18n';
import type { Group, RuleId, ScriptDocument, Unit } from '@open-northland/map-format';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { type EditorMessages, joinSentences } from '../../../i18n/index.js';
import type { RuleReading } from '../../../reading/reading.js';
import { type MapPickDeps, pickMembers } from '../../../rule-lines/map-picks.js';
import { focusBack } from '../../../shell/map/armed.js';
import { createShowOnMap, placeAround } from '../../../shell/map/show-on-map.js';
import { createThingHead } from '../things/head.js';
import type { ThingActions } from '../things/tab.js';
import { createLineUses } from '../things/uses.js';
import type { GroupClothing } from './clothing.js';

export interface GroupFormDeps {
  readonly words: EditorMessages['rules'];
  readonly shell: EditorMessages['shell'];
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  readonly actions: ThingActions;
  readonly commit: (edit: ScriptEdit) => void;
  /** A member pick of the form ended. */
  readonly pickEnded: () => void;
  readonly toast: (text: string) => void;
  /** A passing note of what a step took away, with „Cofnij”. */
  readonly toastUndo: (text: string) => void;
  readonly open: (line: ThingLine) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  readonly showAll: (group: Group) => void;
  /** What a member pick arms and draws. */
  readonly picks: Pick<MapPickDeps, 'words' | 'map' | 'marks'>;
  /** The placed members of group `group`. */
  readonly members: (group: Group) => readonly Unit[];
  /** The places that follow a group, named; null for none. */
  readonly followers: (group: Group) => string | null;
  /** A group as running text names it: „„Bjarni””, or its number without a name. */
  readonly name: (group: Group) => string;
  /** A people group's „Strój”. */
  readonly clothing: GroupClothing;
}

export interface GroupForm {
  readonly element: HTMLElement;
  show(group: Group): void;
  focusName(): void;
  /** After an undo or redo took `was` to `group`: the keyboard on its name, or on „Wskaż na mapie” when
   *  its members changed and no pick goes on. */
  focusChanged(was: Group | undefined, group: Group): void;
  focusRule(rule: RuleId): boolean;
}

/**
 * A group's form: its name, what a group of its kind is, how many the map places in it, „Wskaż na
 * mapie”, which picks members until Esc, „Usuń wszystkich z grupy”, a people group's „Strój” and the
 * rules and computer plans that use it. Each change is one undo step.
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
    explain: words.things.explainThing,
    empty: words.things.nameEmpty,
    taken: words.slots.taken,
    rename: (typed) => (shown === null ? null : deps.actions.rename(shown.id, typed)),
    delete: () => {
      if (shown !== null) deps.actions.delete(shown.id);
    },
    home: () => root,
    perSeat: {
      label: words.things.perSeat,
      tip: words.things.perSeatTip,
      set: (on) => {
        if (shown !== null) deps.commit(setPerSeat(deps.script(), shown.id, on));
      },
    },
  });
  const count = element('p', 'editor-group__members');
  const countNode = element('span', '');
  const show = createShowOnMap(deps.shell);
  count.append(countNode, show.element);
  const pick = button('on-button on-button--primary');
  const clear = button('on-button');
  write(clear, own.emptyGroup);
  const tools = element('div', 'editor-group__tools');
  tools.append(pick, clear);
  const followers = element('p', 'editor-note');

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
      keepsView: true,
      ended: () => {
        deps.pickEnded();
        picking = false;
        setAttribute(pick, 'aria-pressed', 'false');
        if (root.isConnected) focusBack(pick);
      },
    });
  });
  clear.addEventListener('click', () => {
    const group = shown;
    if (group === null || deps.members(group).length === 0) return;
    deps.commit(emptyGroup(deps.script(), group.id));
    deps.toastUndo(formatMessage(own.emptied, { group: deps.name(group) }));
    pick.focus();
  });

  const uses = createLineUses({
    words,
    heading: own.usedBy,
    computer: own.computer,
    reading,
    index,
    open: deps.open,
    openPlan: deps.openPlan,
    showAll: () => {
      if (shown !== null) deps.showAll(shown);
    },
    home: () => root,
  });

  root.append(head.element, count, tools, deps.clothing.element, followers, uses.element);

  return {
    element: root,
    show(group) {
      shown = group;
      head.show({
        field: own.name,
        label: group.label,
        unnamed: own.unnamed,
        number: null,
        about: [own.leads[group.kind], own.about],
        perSeat: { on: group.perSeat === true },
      });
      write(pick, words.slots.pickMembers[group.kind]);
      setTip(pick, own.pickNote[group.kind]);
      const members = deps.members(group);
      const placed = members.length;
      const around = placeAround(members);
      show.set(around === null ? null : () => deps.picks.map.showPlace(around), deps.name(group));
      write(
        countNode,
        placed === 0
          ? // Only a group some rule names is filled by the rules.
            joinSentences(deps.shell, [
              own.nobody[group.kind],
              ...(rulesNaming(index, group.id) > 0 ? [own.filled] : []),
            ])
          : countText(own.members[group.kind], placed, tag),
      );
      setDisabled(clear, placed === 0);
      setAttribute(pick, 'aria-pressed', String(picking));
      deps.clothing.show(group);
      const followed = deps.followers(group);
      setHidden(followers, followed === null);
      write(followers, followed === null ? '' : formatMessage(own.followed, { places: followed }));
      uses.show(group.id, own.unused);
    },
    focusName: () => head.focusName(),
    focusChanged(was, group) {
      if (was === undefined || was.label !== group.label) head.focusName();
      // A member pick that goes on keeps the keyboard on its banner.
      else if (!picking) pick.focus();
    },
    focusRule: (rule) => uses.focusRule(rule),
  };
}
