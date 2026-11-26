import type { MapModel } from '@open-northland/editor/model';
import { readEnding } from '@open-northland/editor/rules';
import { button, element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { declaresVerdict } from './query.js';

export interface EndingLineDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** Show on the Reguły tab the rules that declare a win or a defeat. */
  readonly showRules: () => void;
}

/** The line over the Reguły tabs that says how the match ends. */
export interface EndingLine {
  readonly element: HTMLElement;
  /** Read the map again, where its meta document or its script changed. */
  update(): void;
}

/**
 * The line of UI.md "How the match ends" over the Reguły tabs, as the map holds it: how the match
 * ends, the Gracze stage's words for it, and while the map's own rules decide it how many of them give
 * a win or a defeat, with „Pokaż je”.
 */
export function createEndingLine(deps: EndingLineDeps): EndingLine {
  const own = deps.words.players.ending;
  const said = deps.words.rules.list.ending;
  const root = element('p', 'editor-rules__ending');
  root.setAttribute('aria-label', said.label);
  const choice = element('b', '');
  const rules = element('span', 'editor-rules__ending-rules');
  const show = button('editor-rules__link');
  write(show, said.show);
  show.addEventListener('click', deps.showRules);
  root.append(own.line, ' ', choice, rules, show);
  let readFrom: readonly unknown[] = [];
  return {
    element: root,
    update() {
      const { meta, main } = deps.model;
      if (readFrom[0] === meta && readFrom[1] === main.script) return;
      readFrom = [meta, main.script];
      const reading = readEnding(meta, main.script);
      const name =
        reading.choice === 'eliminate' && meta.kind === 'scenario'
          ? own.choices.eliminateScenario
          : own.choices[reading.choice];
      write(choice, reading.waiting ? formatMessage(own.waiting, { choice: name }) : name);
      const byRules = reading.choice === 'ownRules';
      const all = main.script.folders.flatMap((folder) => folder.rules);
      // A rule that gives one player a win and another a defeat counts on both sides.
      const wins = all.filter((rule) => declaresVerdict(rule, 'won')).length;
      const defeats = all.filter((rule) => declaresVerdict(rule, 'lost')).length;
      const counted = (count: number, forms: PluralForms) =>
        formatMessage(pluralForm(count, forms, bcp47Tag()), { count });
      write(
        rules,
        wins + defeats === 0
          ? said.none
          : formatMessage(said.counts, {
              wins: counted(wins, said.wins),
              defeats: counted(defeats, said.defeats),
            }),
      );
      setHidden(rules, !byRules);
      setHidden(show, !byRules || wins + defeats === 0);
    },
  };
}
