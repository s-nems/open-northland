import { type Siege, siegeTimeline } from '@open-northland/editor/rules';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { element, setAttribute, setStyleVar, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { clockText } from '../../../../controls/clock.js';

/** The span the strip draws: the first hour of the match. */
const HORIZON_SECONDS = 3600;
/** A tick on the scale every 10:00. Editor design value. */
const TICK_SECONDS = 600;
const PERCENT = 100;
/** The most marks the strip writes a count over; more would crowd it. Editor design value. */
const LABELLED_MARKS = 12;
/** The height of a mark of no men on foot, as a share of the tallest. Editor design value. */
const MIN_MARK_SHARE = 0.3;

/** The siege's strip over the first hour: a full mark for each attack of the table, a hollow one for
 *  each repeat after the last, as tall as its men on foot and with their count over it, a ship for an
 *  attack that sails; a tick every ten minutes. */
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
      const most = Math.max(1, ...marks.map((mark) => mark.landPeople));
      const labelled = marks.length <= LABELLED_MARKS;
      const said = marks.map((mark) =>
        formatMessage(words.timelineMark, {
          time: clockText(mark.atSeconds),
          men: mark.landPeople,
          ships: mark.ships,
        }),
      );
      strip.replaceChildren(
        ...marks.map((mark, at) => {
          const node = element('span', 'editor-addon__mark');
          setAttribute(node, 'data-repeat', String(mark.repeat));
          setStyleVar(node, '--at', `${(mark.atSeconds / HORIZON_SECONDS) * PERCENT}%`);
          // The height counts the men on foot against the largest attack of the hour.
          const height = MIN_MARK_SHARE + (1 - MIN_MARK_SHARE) * (mark.landPeople / most);
          setStyleVar(node, '--height', `${height * PERCENT}%`);
          setTip(node, said[at] ?? '');
          if (labelled) node.append(markLabel(mark.landPeople, mark.ships));
          return node;
        }),
      );
      setAttribute(
        strip,
        'aria-label',
        marks.length === 0
          ? words.timelineNone
          : formatMessage(words.timelineLabel, { times: said.join('; ') }),
      );
    },
  };
}

/** The men on foot over a mark, and a ship with their count when the attack sails too. */
function markLabel(men: number, ships: number): HTMLElement {
  const label = element('span', 'editor-addon__mark-label');
  label.setAttribute('aria-hidden', 'true');
  write(label, String(men));
  if (ships > 0) {
    const sail = element('span', 'editor-addon__mark-ships', GLYPH.boardShip);
    sail.append(String(ships));
    label.append(sail);
  }
  return label;
}
