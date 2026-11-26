import type { Rule, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import {
  groupText,
  placeText,
  type ScriptEdit,
  type ScriptIndex,
  setRule,
} from '@open-northland/editor/rules';
import { button, element, setHidden, setTip, write } from '../../../../../hud/dom/parts/dom.js';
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
  /** Open the Texts and files stage, where the objective's text is written. */
  readonly openTexts: () => void;
  /** Open place or group `id` in its tab. */
  readonly openThing: (id: string) => void;
}

export function sectionHeading(text: string): HTMLElement {
  const heading = element('h3', 'on-section');
  write(heading, text);
  return heading;
}

/** A part of the opened rule drawn once and kept up to date. */
export interface RulePart {
  readonly elements: readonly HTMLElement[];
  update(rule: Rule): void;
}

/** „Cele misji” (UI.md "Opened rule"): „Pokaż w celach misji” and the objective's text in the shown
 *  language, which the Texts and files stage edits; without a text, the way there. */
export function createObjectives(deps: AboutDeps, current: () => Rule | undefined): RulePart {
  const opened = deps.words.rules.opened;
  const row = element('label', 'editor-rule__switch editor-rule__goal');
  const text = element('span', '');
  write(text, opened.showGoal);
  const note = element('small', 'editor-rule__sub');
  write(note, opened.showGoalNote);
  text.append(note);
  const visible = createSwitch(opened.showGoal, opened.showGoalTip, (on) => {
    const rule = current();
    if (rule !== undefined) deps.commit(setRule(deps.script(), rule.id, { setting: 'visible', value: on }));
  });
  visible.element.dataset.focus = 'visible';
  row.append(text, visible.element);
  const shown = element('p', 'editor-rule__goaltext');
  setTip(shown, opened.goalTextLater);
  const toTexts = button('editor-link');
  toTexts.dataset.focus = 'goalText';
  write(toTexts, opened.writeInTexts);
  toTexts.addEventListener('click', () => deps.openTexts());
  const missing = element('p', 'editor-rule__goaltext');
  const lacking = element('span', '');
  write(lacking, opened.noGoalText);
  missing.append(lacking, ' ', toTexts);
  return {
    elements: [sectionHeading(opened.objectives), row, shown, missing],
    update(rule) {
      visible.update(rule.visible, true);
      const goal = rule.goalText === undefined ? undefined : deps.reading.names.text(rule.goalText);
      const asked = rule.visible || rule.goalText !== undefined;
      write(shown, goal ?? '');
      setHidden(shown, !asked || goal === undefined);
      setHidden(missing, !asked || goal !== undefined);
    },
  };
}

/**
 * „Powiązania” (UI.md "Opened rule"): the rules that switch rule `id` on or off, show it among the
 * objectives or wait for it, each a link that opens it, then „Używa:” with its places and groups, each
 * a link to its form. It is drawn anew only when what it says changed.
 */
export function createLinks(deps: AboutDeps): { readonly element: HTMLElement; update(id: RuleId): void } {
  const { reading } = deps;
  const opened = deps.words.rules.opened;
  const body = element('div', 'editor-rule__about');
  let said = '';
  const paragraph = (lead: string, items: readonly (Node | string)[]): HTMLElement => {
    const node = element('p', 'editor-rule__links');
    node.append(
      `${lead} `,
      ...items.flatMap((item, at) => (at === 0 ? [item] : [opened.joiner, item])),
      opened.end,
    );
    return node;
  };
  return {
    element: body,
    update(id) {
      const found = ruleLinks(deps.index, id);
      const kinds = LINK_KINDS.flatMap((kind) => {
        const rules = found.get(kind);
        if (rules === undefined) return [];
        const titles = rules.map(({ rule, skipped }) => {
          const title = reading.title(rule);
          return { rule, text: skipped ? formatMessage(opened.skippedRule, { rule: title }) : title };
        });
        return [{ kind, titles }];
      });
      const things = usedThings(deps.index, reading.names, id).map((thing) =>
        thing.kind === 'place'
          ? {
              id: thing.place.id,
              text: formatMessage(opened.usedThings[thing.place.kind], {
                name: placeText(thing.place.id, reading.context),
              }),
            }
          : {
              id: thing.group.id,
              text: formatMessage(opened.usedThings[thing.group.kind], {
                name: groupText(thing.group.id, reading.context),
              }),
            },
      );
      const saying = JSON.stringify([kinds, things]);
      if (saying === said) return;
      said = saying;
      const parts: HTMLElement[] = [];
      for (const { kind, titles } of kinds) {
        const links = titles.map(({ rule, text }) => {
          const control = button('editor-link');
          write(control, text);
          control.addEventListener('click', () => deps.select(rule));
          return control;
        });
        parts.push(paragraph(opened.linkKinds[kind], links));
      }
      if (kinds.length === 0) {
        const none = element('p', 'editor-rule__links');
        write(none, opened.noLinks);
        parts.push(none);
      }
      if (things.length > 0) {
        const links = things.map(({ id: thing, text }) => {
          const control = button('editor-link');
          write(control, text);
          control.addEventListener('click', () => deps.openThing(thing));
          return control;
        });
        parts.push(paragraph(opened.uses, links));
      }
      body.replaceChildren(sectionHeading(opened.links), ...parts);
    },
  };
}
