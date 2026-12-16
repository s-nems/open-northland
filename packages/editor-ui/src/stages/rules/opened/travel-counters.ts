import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type ScriptEdit,
  type ScriptIndex,
  scriptIndex,
  setBeforeTravel,
  travelCounters,
} from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { RuleId, ScriptDocument } from '@open-northland/map-format';
import { GLYPH } from '@open-northland/ui/icons';
import { button, element, setHidden, write } from '@open-northland/ui/parts/dom';
import type { EditorMessages } from '../../../i18n/index.js';
import { counterChoices } from '../../../reading/counters.js';
import type { RuleReading } from '../../../reading/reading.js';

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
  const indexes = new Map<MapScopeModel, ScriptIndex>();
  const indexOf = (scope: MapScopeModel): ScriptIndex => {
    const index = indexes.get(scope) ?? scriptIndex(scope);
    indexes.set(scope, index);
    return index;
  };
  return {
    element: root,
    update(rule) {
      const journeys = travelCounters(model, deps.script(), rule, indexOf);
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
            ...counterChoices(counters, words.rules.slots).map(({ label }, nth) => {
              const control = button('editor-option', GLYPH.plus);
              control.append(label);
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
