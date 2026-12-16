import { type MapModel, type MapScopeModel, scopeOfDocument } from '@open-northland/editor/model';
import { namingRules, type ScriptIndex, scriptIndex } from '@open-northland/editor/rules';
import { currentLocale, mapTextLanguage } from '@open-northland/i18n';
import type { RuleId } from '@open-northland/map-format';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import { ruleName, shownLabel } from '../../../reading/names.js';
import { subMapName } from '../../../sub-maps/name.js';
import { thingList } from '../things/uses.js';

export interface ElsewhereDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The map the view shows, whose own uses the form lists itself. */
  readonly scope: MapScopeModel;
  /** Show the map of scope `subMap` with rule `rule` open in Reguły. */
  readonly openRuleIn: (subMap: MapScopeModel['subMap'], rule: RuleId) => void;
}

/** „W innych mapach”: the rules of every other map of the map that name a shared counter, under that
 *  map's name, each a link that shows the map with the rule open. */
export function createElsewhereUses(deps: ElsewhereDeps): {
  readonly element: HTMLElement;
  /** Show the uses of `id`, or nothing for null. */
  show(id: string | null): void;
} {
  const { words, model, scope } = deps;
  const root = element('section', 'editor-thing__waits');
  const heading = element('h4', 'on-section');
  write(heading, words.rules.signals.elsewhere);
  const groups = element('div', 'editor-thing__groups');
  root.append(heading, groups);
  /** Each other map's index, which catches up with its script at each question. */
  const indexes = new Map<MapScopeModel, ScriptIndex>();
  const indexOf = (of: MapScopeModel): ScriptIndex => {
    const index = indexes.get(of) ?? scriptIndex(of);
    indexes.set(of, index);
    return index;
  };
  const language = mapTextLanguage(currentLocale());
  const titleOf = (of: MapScopeModel): string => {
    const subMap = scopeOfDocument(of.script);
    if (subMap === null) return words.subMaps.main;
    return shownLabel(subMapName(model.meta, subMap, language, words.rules.slots.subMapApart)) ?? subMap;
  };
  const link = (of: MapScopeModel, id: RuleId): HTMLElement => {
    const found = indexOf(of).rule(id);
    const item = element('li', 'editor-thing__use');
    const open = button('editor-thing__link');
    write(open, ruleName(words.rules.list, (found?.run ?? 0) + 1, found?.rule.label));
    open.addEventListener('click', () => deps.openRuleIn(of.subMap, id));
    item.append(open);
    return item;
  };
  return {
    element: root,
    show(id) {
      const others = id === null ? [] : [model.main, ...model.subMaps.values()].filter((of) => of !== scope);
      const used = others.flatMap((of) => {
        const rules = id === null ? [] : [...namingRules(indexOf(of), id)];
        return rules.length === 0 ? [] : [{ of, rules }];
      });
      groups.replaceChildren(
        ...used.map(({ of, rules }) => {
          const block = element('div', 'editor-thing__group');
          const caption = element('h5', 'editor-thing__caption');
          write(caption, titleOf(of));
          block.append(
            caption,
            thingList(rules, (rule) => link(of, rule), words.rules.list.delete.andMore),
          );
          return block;
        }),
      );
      setHidden(root, used.length === 0);
    },
  };
}
