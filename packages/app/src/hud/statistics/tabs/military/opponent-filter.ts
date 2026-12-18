import { formatNumber, messages } from '@open-northland/i18n';
import { components } from '@open-northland/sim';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { createFilterChips, type FilterChip } from '../../chips.js';
import type { StatisticsTabDeps } from '../../tab.js';
import { ALL_OPPONENTS, type Opponent, type OpponentFilter } from './kills.js';

/** Opponents a strip of chips shows; past them the filter is a dropdown. */
export const MAX_OPPONENT_CHIPS = 4;

export interface OpponentPicker {
  readonly element: HTMLElement;
  update(opponents: readonly Opponent[], active: OpponentFilter): void;
}

const keyOf = (filter: OpponentFilter): string => String(filter);
const filterOf = (key: string): OpponentFilter => (key === ALL_OPPONENTS ? ALL_OPPONENTS : Number(key));

/** Whose kills the table shows: every opponent or one, each named and coloured as the HUD names its seat,
 *  the unowned key as the wild and neutral. */
export function createOpponentPicker(
  seats: StatisticsTabDeps['seats'],
  onPick: (filter: OpponentFilter) => void,
): OpponentPicker {
  const copy = messages().hud.statisticsMilitary;
  const root = element('div', 'on-stats-opponents');
  const chips = createFilterChips<string>(copy.opponents, (key) => onPick(filterOf(key)));
  const dropdown = dropdownControl<string>({
    label: copy.opponents,
    className: 'on-res-select',
    entries: [],
    active: ALL_OPPONENTS,
    onPick: (key) => onPick(filterOf(key)),
  });
  dropdown.root.classList.add('on-res-field', 'on-stats-opponents__select');
  root.append(chips.element, dropdown.root);

  const nameOf = (owner: number): string =>
    owner === components.UNOWNED_KEY ? copy.unowned : seats.name(owner);

  return {
    element: root,
    update(opponents, active) {
      const total = opponents.reduce((sum, opponent) => sum + opponent.killed, 0);
      const asChips = opponents.length <= MAX_OPPONENT_CHIPS;
      setHidden(chips.element, !asChips);
      setHidden(dropdown.root, asChips);
      if (asChips) {
        const list: FilterChip<string>[] = [
          { key: ALL_OPPONENTS, label: copy.allOpponents, count: total },
          ...opponents.map((opponent) => ({
            key: keyOf(opponent.owner),
            label: nameOf(opponent.owner),
            count: opponent.killed,
            ...(opponent.owner === components.UNOWNED_KEY ? {} : { colour: seats.colour(opponent.owner) }),
          })),
        ];
        chips.update(list, keyOf(active));
        return;
      }
      const choices: DropdownChoice<string>[] = [
        { id: ALL_OPPONENTS, label: copy.allOpponents, detail: formatNumber(total) },
        ...opponents.map((opponent) => ({
          id: keyOf(opponent.owner),
          label: nameOf(opponent.owner),
          detail: formatNumber(opponent.killed),
        })),
      ];
      dropdown.setEntries(choices);
      dropdown.setActive(keyOf(active));
    },
  };
}
