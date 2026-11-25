import { type Siege, siegeTimeline } from '@open-northland/editor/rules';
import { element, setAttribute, setStyleVar, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText } from './clock.js';

/** The span the strip draws: the first hour of the match (UI.md "Dodatki"). */
const HORIZON_SECONDS = 3600;
/** A tick on the scale every 10:00. Editor design value. */
const TICK_SECONDS = 600;
const PERCENT = 100;

/** The siege's strip over the first hour: a full mark for each launch of the table, a hollow one for
 *  each repeat after the last, a tick every ten minutes. */
export interface SiegeTimeline {
  readonly element: HTMLElement;
  show(siege: Siege): void;
}

export function createSiegeTimeline(words: EditorMessages['rules']['addons']['siege']): SiegeTimeline {
  const root = element('figure', 'editor-addon__timeline');
  const strip = element('div', 'editor-addon__strip');
  strip.setAttribute('role', 'img');
  const ticks = element('div', 'editor-addon__ticks');
  ticks.setAttribute('aria-hidden', 'true');
  for (let at = 0; at <= HORIZON_SECONDS; at += TICK_SECONDS) {
    const tick = element('span', 'editor-addon__tick');
    write(tick, clockText(at));
    setStyleVar(tick, '--at', `${(at / HORIZON_SECONDS) * PERCENT}%`);
    ticks.append(tick);
  }
  const note = element('figcaption', 'editor-note');
  write(note, words.timelineNote);
  root.append(strip, ticks, note);
  return {
    element: root,
    show(siege) {
      const marks = siegeTimeline(siege, HORIZON_SECONDS);
      strip.replaceChildren(
        ...marks.map((mark) => {
          const node = element('span', 'editor-addon__mark');
          setAttribute(node, 'data-repeat', String(mark.repeat));
          setStyleVar(node, '--at', `${(mark.atSeconds / HORIZON_SECONDS) * PERCENT}%`);
          setTip(
            node,
            formatMessage(words.timelineMark, {
              time: clockText(mark.atSeconds),
              men: mark.landMen,
              ships: mark.ships,
            }),
          );
          return node;
        }),
      );
      const times = marks.map((mark) => clockText(mark.atSeconds)).join(', ');
      setAttribute(
        strip,
        'aria-label',
        marks.length === 0 ? words.timelineNone : formatMessage(words.timelineLabel, { times }),
      );
    },
  };
}
