import type { MapModel } from '@open-northland/editor/model';
import { type ScriptEdit, setBeforeTravel, travelCounters } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { RuleId, ScriptDocument } from '@open-northland/map-format';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import { counterChoices } from '../../../reading/counters.js';
import type { RuleReading } from '../../../reading/reading.js';
import { scopeIndex } from '../../../reading/scope-index.js';

export interface TravelCountersDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  readonly reading: RuleReading;
  readonly script: () => ScriptDocument;
  readonly commit: (edit: ScriptEdit) => void;
  /** Put the keyboard on action `at` of the rule, just written. */
  readonly focusAction: (at: number) => void;
}

/** Under „Skutki” of a rule that leaves for another map: the shared counters that map's rules read and
 *  this rule does not set on the way, each a button that sets it before the journey. */
export function createTravelCounters(deps: TravelCountersDeps): {
  readonly element: HTMLElement;
  update(rule: RuleId): void;
} {
  const { words, model, reading } = deps;
  const { opened } = words.rules;
  const root = element('div', '');
  return {
    element: root,
    update(rule) {
      const journeys = travelCounters(model, deps.script(), rule, scopeIndex);
      root.replaceChildren(
        ...journeys.map(({ at, to, counters }) => {
          const line = element('p', 'editor-rule__add');
          const lead = element('span', 'editor-note');
          write(
            lead,
            to === null
              ? opened.setBeforeReturn
              : formatMessage(opened.setBeforeTravel, { map: reading.names.subMap(to) ?? to }),
          );
          line.append(
            lead,
            ...counterChoices(counters, words.rules.slots).map(({ label, detail }, nth) => {
              const control = button('editor-option');
              write(control, label);
              setTip(control, detail);
              control.addEventListener('click', () => {
                const counter = counters[nth];
                if (counter === undefined) return;
                deps.commit(setBeforeTravel(deps.script(), rule, at, counter.id));
                deps.focusAction(at);
              });
              return control;
            }),
          );
          return line;
        }),
      );
      setHidden(root, journeys.length === 0);
    },
  };
}
