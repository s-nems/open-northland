import { duration, repeatsUnpaced, type SentenceContext } from '@open-northland/editor/rules';
import type { Rule } from '@open-northland/map-format';
import { button, element, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { lineKey, slotNoun } from '../../../rule-lines/line-view.js';
import { emptySlots, type LineView } from '../../../rule-lines/lines.js';
import { BLOCKING_SIGN, paintMark } from '../../../shell/marks.js';

/** A select of how many must hold shows from this many conditions; one reads „Gdy:”. */
export const REQUIRE_FROM = 2;
const WARNING_SIGN = '!';

export interface RemarksDeps {
  readonly words: EditorMessages;
  readonly context: SentenceContext;
  /** Whether `rule` is off at the start and nothing brings it into play (`outOfPlay`). */
  readonly outOfPlay: (rule: Rule) => boolean;
  /** Give the control with focus key `key` the keyboard, and outline its row. */
  readonly land: (key: string) => void;
}

/** A link of a remark: its words and the control it lands on. */
interface Landing {
  readonly text: string;
  readonly key: string;
}

/** What a remark says, as data, so the remarks are drawn anew only when what they say changed. */
type Remark =
  | {
      readonly kind: 'fill';
      readonly lines: readonly { readonly line: string; readonly slots: readonly Landing[] }[];
    }
  | { readonly kind: 'link'; readonly link: Landing }
  | { readonly kind: 'check'; readonly text: string };

/** What fixes a rule that repeats unpaced: the pause it can take back, else the choice of how many
 *  conditions must hold, else a new condition. */
function unpacedControl(rule: Rule): string {
  if (rule.require === 'all') return 'pause';
  return rule.conditions.length >= REQUIRE_FROM ? 'require' : 'conditions:add';
}

/**
 * What the opened rule lacks, each a link to the control that fixes it: its
 * empty slots line by line („Uzupełnij: skutek 1: gracz, ile · skutek 2: zawód”), being off at start
 * with nothing to switch it on, repeating with no time to pace it; then the Check stage's remarks about
 * it, by their sentences.
 */
export function createRemarks(deps: RemarksDeps): {
  readonly element: HTMLElement;
  update(rule: Rule, lines: readonly LineView[], checks: readonly string[]): void;
} {
  const opened = deps.words.rules.opened;
  const body = element('div', 'editor-rule__remarks');
  const list = element('ul', 'editor-rule__warnings');
  list.setAttribute('aria-label', opened.warningsLabel);
  body.append(list);
  let said = '';

  const remarksOf = (rule: Rule, lines: readonly LineView[], checks: readonly string[]): Remark[] => {
    const remarks: Remark[] = [];
    const empty = emptySlots(lines);
    const named = lines.flatMap((line) => {
      const own = empty.filter((slot) => slot.list === line.list && slot.index === line.index);
      if (own.length === 0) return [];
      const number = lines.filter((each) => each.list === line.list).indexOf(line) + 1;
      return [
        {
          line: formatMessage(opened.lineNames[line.list], { number }),
          slots: own.map((slot) => ({
            text: slotNoun(opened, slot.field, slot.within),
            key: lineKey(slot.list, slot.index, `slot:${slot.field}`),
          })),
        },
      ];
    });
    if (named.length > 0) remarks.push({ kind: 'fill', lines: named });
    if (deps.outOfPlay(rule)) remarks.push({ kind: 'link', link: { text: opened.neverOn, key: 'active' } });
    if (repeatsUnpaced(rule)) {
      const time = duration(deps.context.checkSeconds, deps.context);
      const text = formatMessage(opened.unpaced, { time });
      remarks.push({ kind: 'link', link: { text, key: unpacedControl(rule) } });
    }
    for (const text of checks) remarks.push({ kind: 'check', text });
    return remarks;
  };

  const link = ({ text, key }: Landing): HTMLButtonElement => {
    const control = button('editor-link');
    write(control, text);
    control.addEventListener('click', () => deps.land(key));
    return control;
  };
  const itemOf = (remark: Remark): HTMLElement => {
    const item = element('li', '');
    const mark = element('span', 'editor-mark');
    // A required field left empty keeps the game from loading the map, as Sprawdzenie marks it.
    if (remark.kind === 'fill') paintMark(mark, 'blocking', BLOCKING_SIGN);
    else paintMark(mark, 'warnings', WARNING_SIGN);
    const text = element('span', '');
    switch (remark.kind) {
      case 'fill':
        text.append(
          opened.fill,
          ...remark.lines.flatMap(({ line, slots: own }, at) => [
            ...(at === 0 ? [] : [deps.words.shell.partJoiner]),
            formatMessage(opened.fillGroup, { line }),
            ...own.flatMap((slot, place) => [
              ...(place === 0 ? [] : [deps.words.shell.listJoiner]),
              link(slot),
            ]),
          ]),
          opened.end,
        );
        break;
      case 'link':
        text.append(link(remark.link));
        break;
      case 'check':
        write(text, remark.text);
        break;
    }
    item.append(mark, text);
    return item;
  };

  return {
    element: body,
    update(rule, lines, checks) {
      const remarks = remarksOf(rule, lines, checks);
      const saying = JSON.stringify(remarks);
      if (saying === said) return;
      said = saying;
      list.replaceChildren(...remarks.map(itemOf));
      list.hidden = remarks.length === 0;
    },
  };
}
