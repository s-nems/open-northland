import { Label } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import type { LatticeNode } from '@open-northland/editor/objects';
import {
  addChestOpenedRule,
  chestWatchers,
  commitScriptEdit,
  scriptIndex,
} from '@open-northland/editor/rules';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { createNote } from '../../../shell/note.js';
import { refusalText } from '../../rules/things/tab.js';
import type { RuleLinks } from './rule-links.js';

/** The key of „Dodaj regułę po otwarciu tej skrzyni”, which the keyboard comes back to from Reguły. */
const ADD_KEY = 'chest.rule.add';

export interface ChestRulesDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, whose rules the chest's rules join. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly links: RuleLinks;
}

/** What a selected chest's properties say of what happens when it is opened. */
export interface ChestRules {
  /** The two ways a chest pays, and the rules that wait for the chest on node `at` with the way to add one. */
  parts(at: LatticeNode): HTMLElement[];
}

/**
 * The rules part of a selected chest: a ready reward from the list, or a rule that decides; the rules
 * whose condition watches the chest's place as links, and „Dodaj regułę po otwarciu tej skrzyni”, which
 * writes the rule that fires once the chest is opened, at the end of the last folder, and opens it in
 * Reguły for its results.
 */
export function createChestRules(deps: ChestRulesDeps): ChestRules {
  const { words, scope } = deps;
  const own = words.objects.select;
  const index = scriptIndex(scope);
  const line = (text: string): HTMLElement => {
    const note = element('p', 'editor-note');
    write(note, text);
    return note;
  };
  /** A name the format takes, or none. */
  const fitting = (name: string): string | undefined => (Label.safeParse(name).success ? name : undefined);

  function add(at: LatticeNode, refused: (text: string) => void): void {
    const script = scope.script;
    const folder = script.folders.at(-1);
    if (folder === undefined) return;
    // „Skrzynia 1”, „Skrzynia 2”: the first number no place is named by.
    const taken = new Set(script.places.map((place) => place.label));
    let number = 1;
    while (taken.has(formatMessage(own.chestAreaName, { number }))) number += 1;
    const area = formatMessage(own.chestAreaName, { number });
    const edit = addChestOpenedRule(script, { folder: folder.id, at: folder.rules.length }, at, {
      area: fitting(area),
      rule: fitting(formatMessage(own.chestRuleName, { area })),
    });
    if (edit.rule === null || edit.refused !== null) {
      refused(edit.refused === null ? words.shell.noFreeId : refusalText(words, edit.refused));
      return;
    }
    commitScriptEdit(deps.model, deps.history, edit);
    deps.links.openRule(edit.rule, ADD_KEY);
  }

  return {
    parts(at) {
      const row = element('div', 'editor-objects__field');
      const caption = element('span', 'editor-objects__caption');
      write(caption, own.chestRules);
      const note = createNote();
      const control = button('on-button editor-objects__chest-rule');
      write(control, own.chestRuleAdd);
      setTip(control, own.chestRuleAddTip);
      control.setAttribute(KEY_ATTRIBUTE, ADD_KEY);
      control.addEventListener('click', () => add(at, (text) => note.say(text)));
      const watchers = chestWatchers(scope.script, index, at);
      row.append(caption, deps.links.ruleList(watchers, own.chestRulesNone), control, note.element);
      return [line(own.chestWayReward), line(own.chestWayRule), row];
    },
  };
}
