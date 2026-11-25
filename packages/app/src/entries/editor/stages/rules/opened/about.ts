import type { Rule, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import {
  groupText,
  placeText,
  type ScriptEdit,
  type ScriptIndex,
  setRule,
} from '@open-northland/editor/rules';
import { button, element, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import { createSwitch } from '../../../../../hud/dom/parts/switch.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { RuleReading } from '../reading.js';
import { LINK_KINDS, ruleLinks, usedThings } from './links.js';

/** What „Cele misji” and „Powiązania” read, change and lead to. */
export interface AboutDeps {
  readonly words: EditorMessages;
  readonly reading: RuleReading;
  readonly index: ScriptIndex;
  readonly script: () => ScriptDocument;
  readonly commit: (edit: ScriptEdit) => void;
  /** Open rule `id`, in the list too. */
  readonly select: (id: RuleId) => void;
}

export function sectionHeading(text: string): HTMLElement {
  const heading = element('h3', 'on-section');
  write(heading, text);
  return heading;
}

/** „Cele misji” (UI.md "Opened rule"): „Pokaż w celach misji” and the objective's text in the shown
 *  language, which the Texts and files stage edits. */
export function objectives(rule: Rule, deps: AboutDeps): HTMLElement[] {
  const opened = deps.words.rules.opened;
  const row = element('label', 'editor-rule__switch editor-rule__goal');
  const text = element('span', '');
  write(text, opened.showGoal);
  const note = element('small', 'editor-rule__sub');
  write(note, opened.showGoalNote);
  text.append(note);
  const visible = createSwitch(opened.showGoal, opened.showGoalTip, (on) =>
    deps.commit(setRule(deps.script(), rule.id, { setting: 'visible', value: on })),
  );
  visible.update(rule.visible, true);
  visible.element.dataset.focus = 'visible';
  row.append(text, visible.element);
  const parts: HTMLElement[] = [sectionHeading(opened.objectives), row];
  if (rule.visible || rule.goalText !== undefined) {
    const goal = rule.goalText === undefined ? undefined : deps.reading.names.text(rule.goalText);
    const shown = element('p', 'editor-rule__goaltext');
    write(shown, goal ?? opened.noGoalText);
    setTip(shown, opened.goalTextLater);
    parts.push(shown);
  }
  return parts;
}

/** „Powiązania” (UI.md "Opened rule"): the rules that switch rule `id` on or off, show it or wait for
 *  it, each a link that opens it, then „Używa:” with its places and groups. */
export function links(id: RuleId, deps: AboutDeps): HTMLElement[] {
  const { reading } = deps;
  const opened = deps.words.rules.opened;
  const parts: HTMLElement[] = [sectionHeading(opened.links)];
  const found = ruleLinks(deps.index, id);
  const paragraph = (lead: string, items: readonly (Node | string)[]): HTMLElement => {
    const node = element('p', 'editor-rule__links');
    node.append(
      `${lead} `,
      ...items.flatMap((item, at) => (at === 0 ? [item] : [opened.joiner, item])),
      opened.end,
    );
    return node;
  };
  for (const kind of LINK_KINDS) {
    const rules = found.get(kind);
    if (rules === undefined) continue;
    const items = rules.map(({ rule, skipped }) => {
      const control = button('editor-link');
      const title = reading.title(rule);
      write(control, skipped ? formatMessage(opened.skippedRule, { rule: title }) : title);
      control.addEventListener('click', () => deps.select(rule));
      return control;
    });
    parts.push(paragraph(opened.linkKinds[kind], items));
  }
  if (found.size === 0) {
    const none = element('p', 'editor-rule__links');
    write(none, opened.noLinks);
    parts.push(none);
  }
  const things = usedThings(deps.index, reading.names, id).map((thing) =>
    thing.kind === 'place'
      ? formatMessage(opened.usedThings[thing.place.kind], {
          name: placeText(thing.place.id, reading.context),
        })
      : formatMessage(opened.usedThings[thing.group.kind], {
          name: groupText(thing.group.id, reading.context),
        }),
  );
  if (things.length > 0) parts.push(paragraph(opened.uses, things));
  return parts;
}
