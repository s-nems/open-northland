import { RANKED_START_RATING, type RankedSeason } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { node, textButton } from '../dom.js';
import type { RankingContext } from './context.js';
import { formatDay, formatDays, formatPoints } from './format.js';
import { notice } from './notice.js';

/** A season as the list names it: the running one by its state, a past one by its days. */
function seasonChoice({ id, name, state, startsAt, endsAt }: RankedSeason): DropdownChoice<string> {
  const states = messages().ranking.seasonStates;
  if (state === 'running' || state === 'closing')
    return { id: String(id), label: name, detail: states[state] };
  return { id: String(id), label: name, detail: endsAt === null ? '' : formatDays(startsAt, endsAt) };
}

/** The season the ranking is of: its name, or a list where there is one to choose from. */
export function seasonPicker(onPick: (season: RankedSeason) => void) {
  const name = node('strong', 'ranking-season');
  let begun: readonly RankedSeason[] = [];
  const list = dropdownControl<string>({
    label: messages().ranking.season,
    className: 'main-menu__dropdown',
    entries: [{ id: '', label: '' }],
    active: '',
    onPick(id) {
      const picked = begun.find((season) => String(season.id) === id);
      if (picked !== undefined) onPick(picked);
    },
  });
  list.root.hidden = true;
  return {
    elements: [name, list.root],
    show(season: RankedSeason, seasons: readonly RankedSeason[]): void {
      begun = seasons;
      const single = begun.length < 2;
      name.textContent = season.name;
      name.hidden = !single;
      list.root.hidden = single;
      if (single) return;
      list.setEntries(begun.map(seasonChoice));
      list.setActive(String(season.id));
    },
  };
}

/** What stands in place of the ranking before the first season. */
export function noSeason(seasons: readonly RankedSeason[]): HTMLElement {
  const { empty } = messages().ranking;
  const next = seasons.find(({ state }) => state === 'upcoming');
  const hint =
    next === undefined
      ? ''
      : formatMessage(empty.seasonStarts, { season: next.name, date: formatDay(next.startsAt) });
  return notice({ title: empty.noSeason, hint, marked: true });
}

/** What stands in place of a list of a season nobody has played in. `play` leads to a ranked game, null where
 *  none can be played. */
export function untouchedSeason(play: (() => void) | null): HTMLElement {
  const title = messages().ranking.empty.season;
  if (play === null) return notice({ title, marked: true });
  return notice({
    title,
    action: textButton('main-menu__primary is-small', messages().networkRanked.own.play, play),
    marked: true,
  });
}

/** What a season begins with, beside its empty list. */
export function seasonFacts({ api, closed }: RankingContext, season: RankedSeason): HTMLElement {
  const copy = messages().ranking.facts;
  const element = node('div', 'menu-panel__scroll');
  const list = node('dl', 'network-facts');
  const fact = (label: string, value: string): void => {
    const row = node('div');
    row.append(node('dt', '', label), node('dd', '', value));
    list.append(row);
  };
  fact(copy.from, formatDay(season.startsAt));
  fact(
    copy.start,
    formatMessage(messages().networkRanked.points, { points: formatPoints(RANKED_START_RATING) }),
  );
  element.append(node('h2', '', season.name), list);
  void api.config().then((answer) => {
    if (closed.aborted || !answer.ok || answer.value.season?.id !== season.id) return;
    const { settings } = answer.value;
    if (settings !== null) fact(copy.pool, String(settings.pool.length));
  });
  return element;
}
