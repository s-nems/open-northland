import type { Seat } from '@open-northland/data';
import { seatRanges, setRuleSeats } from '@open-northland/editor/rules';
import { formatMessage } from '@open-northland/i18n';
import type { Rule } from '@open-northland/map-format';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { type AboutDeps, type RulePart, sectionHeading } from './about.js';

/** The focus key of „Powtórz dla graczy”; a seat's box takes it with the seat, the two shortcuts
 *  with `all` and `none`. */
export const SEATS_KEY = 'ruleSeats';

/**
 * „Powtórz dla graczy”: one field that says the seats the rule runs for and opens their list, each
 * seat a box, with every seat and none a press away. No seat ticked is a rule that runs once. The
 * list holds every seat of the roster that is not closed; a seat the rule runs for that the roster
 * lacks or closed keeps its box, so the author can take it out.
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

  const heading = sectionHeading(opened.seatsTitle);
  setTip(heading, opened.ruleSeatsTip);
  // The dropdown skin, so the field reads as the other choosers do; its list is the panel below.
  const field = element('span', 'on-res-field editor-form__select editor-rule__seats-field');
  const select = element('div', 'on-res-select');
  const face = button('on-res-select-btn');
  const said = element('span', 'on-res-select-btn-label');
  face.append(said);
  select.append(face);
  field.append(select);
  face.dataset.focus = SEATS_KEY;
  const panel = element('div', 'editor-rule__seats-panel');
  const shortcuts = element('div', 'editor-rule__seats-shortcuts');
  const shortcut = (key: string, text: string, seats: () => readonly Seat[]): HTMLButtonElement => {
    const press = button('on-button');
    write(press, text);
    press.dataset.focus = `${SEATS_KEY}:${key}`;
    press.addEventListener('click', () => commit(seats()));
    return press;
  };
  shortcuts.append(
    shortcut('all', opened.seatsAll, open),
    shortcut('none', opened.seatsNone, () => []),
  );
  const boxes = element('div', 'editor-rule__seats');
  boxes.setAttribute('role', 'group');
  boxes.setAttribute('aria-label', opened.ruleSeats);
  panel.append(shortcuts, boxes);

  let expanded = false;
  let shownRule: string | undefined;
  const showPanel = (): void => {
    setHidden(panel, !expanded);
    face.setAttribute('aria-expanded', String(expanded));
  };
  face.addEventListener('click', () => {
    expanded = !expanded;
    showPanel();
  });
  showPanel();

  let drawn = '';
  return {
    elements: [heading, field, panel],
    update(rule) {
      if (rule.id !== shownRule) {
        shownRule = rule.id;
        expanded = false;
        showPanel();
      }
      const runs = rule.seats ?? [];
      const joiner = deps.words.shell.listJoiner;
      const text =
        runs.length === 0
          ? opened.seatsOnce
          : formatMessage(opened.seatsSome, { seats: seatRanges(runs, joiner) });
      write(said, text);
      face.setAttribute('aria-label', `${opened.seatsTitle}: ${text}`);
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
