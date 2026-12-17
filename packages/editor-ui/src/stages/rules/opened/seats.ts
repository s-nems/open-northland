import type { Seat } from '@open-northland/data';
import { setRuleSeats } from '@open-northland/editor/rules';
import type { Rule } from '@open-northland/map-format';
import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { createSwitch } from '@open-northland/ui/parts/switch';
import { type AboutDeps, type RulePart, sectionHeading } from './about.js';

/** The focus key of „Osobna reguła dla każdego gracza”. */
export const SEATS_KEY = 'ruleSeats';

/**
 * „Dla każdego gracza”: the switch that makes the rule one rule for each seat, and the seats it runs
 * for, each a box. Switched on, it runs for every seat of the roster that is not closed; a seat it
 * runs for that the roster lacks or closed keeps its box, so the author can take it out.
 */
export function createRuleSeats(deps: AboutDeps, current: () => Rule | undefined): RulePart {
  const opened = deps.words.rules.opened;
  const open = (): Seat[] =>
    deps
      .script()
      .seats.filter((row) => row.control !== 'none')
      .map((row) => row.seat);
  const commit = (seats: readonly Seat[]): void => {
    const rule = current();
    if (rule !== undefined) deps.commit(setRuleSeats(deps.script(), rule.id, seats));
  };

  const row = element('label', 'editor-rule__switch');
  const text = element('span', '');
  write(text, opened.forEachSeat);
  setTip(text, opened.forEachSeatTip);
  const each = createSwitch(opened.forEachSeat, opened.forEachSeatTip, (on) => commit(on ? open() : []));
  each.element.dataset.focus = SEATS_KEY;
  row.append(text, each.element);

  const boxes = element('div', 'editor-rule__seats');
  boxes.setAttribute('role', 'group');
  boxes.setAttribute('aria-label', opened.ruleSeats);
  let drawn = '';
  return {
    elements: [sectionHeading(opened.seatsTitle), row, boxes],
    update(rule) {
      const runs = rule.seats ?? [];
      each.update(rule.seats !== undefined, true);
      setHidden(boxes, rule.seats === undefined);
      const listed = [...new Set([...open(), ...runs])].sort((a, b) => a - b);
      const names = listed.map((seat) => deps.reading.names.seatText(seat));
      const key = JSON.stringify([rule.id, listed, names, runs]);
      if (key === drawn) return;
      drawn = key;
      boxes.replaceChildren(
        ...listed.map((seat, at) => {
          const label = element('label', 'editor-rule__seat');
          const box = element('input', '');
          box.type = 'checkbox';
          box.checked = runs.includes(seat);
          box.dataset.focus = `${SEATS_KEY}:${seat}`;
          box.addEventListener('change', () => {
            const held = current()?.seats ?? [];
            commit(box.checked ? [...held, seat] : held.filter((other) => other !== seat));
          });
          const name = element('span', '');
          write(name, names[at] ?? String(seat));
          const chip = deps.reading.names.seatChip(seat);
          if (chip !== undefined) label.style.setProperty('--seat-fill', chip.fill);
          label.append(box, name);
          return label;
        }),
      );
    },
  };
}
