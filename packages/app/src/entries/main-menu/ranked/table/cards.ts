import type { RankedSeason, RankedStanding } from '@open-northland/data';
import { countText, formatMessage, messages } from '@open-northland/i18n';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { node } from '../../dom.js';
import { formatDay, formatDays } from '../format.js';
import { card, standingFigures } from '../parts.js';

/** The days of a season, or since when it runs. */
function seasonDays({ startsAt, endsAt }: RankedSeason): string {
  return endsAt === null
    ? formatMessage(messages().ranking.since, { date: formatDay(startsAt) })
    : formatDays(startsAt, endsAt);
}

/** A season as the list names it: the running one by its state, a past one by its days. */
function seasonChoice(season: RankedSeason): DropdownChoice<string> {
  const { id, name, state } = season;
  const states = messages().ranking.seasonStates;
  const detail = state === 'running' || state === 'closing' ? states[state] : seasonDays(season);
  return { id: String(id), label: name, detail };
}

/** The season the page is about, and the way to another where there is one. */
export function seasonCard(onPick: (season: number) => void) {
  const copy = messages().ranking;
  const name = node('span', 'network-own__season');
  const picker = dropdownControl<string>({
    label: copy.season,
    className: 'main-menu__dropdown',
    entries: [{ id: '', label: '' }],
    active: '',
    onPick: (id) => onPick(Number(id)),
  });
  const about = node('p', 'network-menu__muted');
  const element = card(copy.season, 'network-own ranking-season', name, picker.root);
  element.hidden = true;
  return {
    element,
    /** `begun` are the seasons to choose from; `matches` is null until the server told them. */
    show(
      season: RankedSeason,
      begun: readonly RankedSeason[],
      { players, matches }: { readonly players: number; readonly matches: number | null },
    ): void {
      const single = begun.length < 2;
      name.textContent = season.name;
      name.hidden = !single;
      picker.root.hidden = single;
      if (!single) {
        picker.setEntries(begun.map(seasonChoice));
        picker.setActive(String(season.id));
      }
      about.textContent = [
        seasonDays(season),
        countText(copy.players, players),
        ...(matches === null ? [] : [countText(copy.matchCount, matches)]),
      ].join(' · ');
      element.append(about);
      element.hidden = false;
    },
  };
}

export interface OwnCardDeps {
  readonly showInTable: () => void;
  readonly openProfile: () => void;
}

/** The reader's own place in the season. */
export function ownCard({ showInTable, openProfile }: OwnCardDeps) {
  const copy = messages().ranking;
  const { own } = messages().networkRanked;
  const element = card(own.title, 'network-own');
  element.hidden = true;
  const button = (label: string, run: () => void): HTMLButtonElement => {
    const made = node('button', 'main-menu__ghost', label);
    made.type = 'button';
    made.addEventListener('click', run);
    return made;
  };
  const row = button(copy.inTable, showInTable);
  const actions = node('div', 'ranking-actions');
  actions.append(row, button(copy.ownProfile, openProfile));
  let body: readonly HTMLElement[] = [];
  return {
    element,
    /** `standing` is null before the first match of the season, `signedIn` false for a reader without an account. */
    show(standing: RankedStanding | null, signedIn: boolean): void {
      for (const part of body) part.remove();
      const told =
        standing === null
          ? node('p', 'network-menu__muted', signedIn ? copy.empty.unrated : own.signedOut)
          : standingFigures(standing);
      row.hidden = standing === null;
      body = signedIn ? [told, actions] : [told];
      element.append(...body);
      element.hidden = false;
    },
  };
}
