import type { RankedProfileAnswer, RankedSeason } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import type { RankingContext, RankingPage } from '../context.js';
import { formatLastPlayed, formatPoints, formatRecord } from '../format.js';
import { matchList } from '../matches/list.js';
import { failureNotice, notice, waiting } from '../notice.js';
import { openRowButton, stepRowsByArrow } from '../paged-rows.js';
import { accountLabel, nameOf, placeBadge } from '../player.js';
import { ratingChart } from './chart.js';
import { ratingPoints } from './chart-model.js';

interface SeasonLine {
  readonly id: number;
  readonly name: string;
  readonly place: number | null;
  readonly rating: number | null;
  readonly won: number;
  readonly lost: number;
}

/** The player's seasons, the newest first; the running one stands there before their first game of it. */
export function seasonLines(
  { seasons }: Pick<RankedProfileAnswer, 'seasons'>,
  running: Pick<RankedSeason, 'id' | 'name'> | null,
): readonly SeasonLine[] {
  const played = seasons.map(({ season: id, ...line }): SeasonLine => ({ id, ...line }));
  if (running === null || played.some(({ id }) => id === running.id)) return played;
  return [{ id: running.id, name: running.name, place: null, rating: null, won: 0, lost: 0 }, ...played];
}

/** One player: their season in numbers and as a line, their other seasons and their matches. */
export function profilePage(context: RankingContext, account: string, season?: number): RankingPage {
  const copy = messages().ranking;
  const element = node('div', 'ranking-page ranking-page--profile ranking-scroll');
  const heading = node('span');
  let name = '';
  let shown = season;
  let running: RankedSeason | null = null;
  let viewer: string | null = null;
  let asked = 0;

  const summary = node('div', 'ranking-panel ranking-summary');
  const seasons = node('div', 'ranking-panel ranking-seasons');
  const matches = matchList({ context, of: account, scroller: element });
  const matchesTitle = node('h2', 'ranking-title', copy.matches);
  const top = node('div', 'ranking-profile');
  top.append(summary, seasons);

  const figure = (label: string, value: string, className = ''): HTMLElement => {
    const box = node('div', `ranking-figure ${className}`.trimEnd());
    box.append(node('dt', '', label), node('dd', '', value));
    return box;
  };
  const paintSummary = (profile: RankedProfileAnswer): void => {
    const { standing, against, history } = profile;
    const head = node('div', 'ranking-summary__head');
    head.append(node('h2', 'ranking-title', profile.season?.name ?? copy.season));
    if (standing !== null) {
      head.append(
        node(
          'p',
          'ranking-aside-line',
          formatMessage(copy.profile.last, { when: formatLastPlayed(standing.lastPlayedAt) }),
        ),
      );
    }
    const figures = node('dl', 'ranking-figures');
    if (standing !== null) {
      const best = Math.max(standing.rating, ...history.map(({ rating }) => rating));
      figures.append(
        figure(copy.columns.points, formatPoints(standing.rating), 'is-main'),
        figure(copy.columns.place, String(standing.place)),
        figure(copy.columns.record, formatRecord(standing.won, standing.lost)),
        figure(copy.profile.best, formatPoints(best)),
      );
    }
    // Told from the reader's side: what the player won against them, they lost.
    if (against !== null && against.won + against.lost > 0)
      figures.append(figure(copy.profile.against, formatRecord(against.lost, against.won)));
    summary.replaceChildren(head);
    if (figures.childElementCount > 0) summary.append(figures);
    if (standing === null) summary.append(notice(copy.profile.unrated));
    else if (history.length > 0)
      summary.append(ratingChart(ratingPoints(history, standing.won + standing.lost)));
  };
  const paintSeasons = (profile: RankedProfileAnswer): void => {
    const lines = seasonLines(profile, running);
    seasons.hidden = lines.length === 0;
    const table = node('table', 'ranking-table ranking-table--seasons');
    stepRowsByArrow(table);
    const headRow = node('tr');
    for (const [column, title] of [
      ['season', copy.profile.seasons],
      ['place', copy.columns.place],
      ['points', copy.columns.points],
      ['record', copy.columns.record],
    ] as const) {
      const cell = node('th', `is-${column}`, title);
      cell.scope = 'col';
      headRow.append(cell);
    }
    const head = node('thead');
    head.append(headRow);
    const body = node('tbody');
    for (const line of lines) {
      const row = node('tr', line.id === profile.season?.id ? 'is-shown' : '');
      const title = node('td', 'is-season');
      title.title = line.name;
      const button = openRowButton(row, document.createTextNode(line.name), () => {
        if (line.id !== shown) void show(line.id);
      });
      if (line.id === profile.season?.id) button.setAttribute('aria-current', 'true');
      title.append(button);
      const place = node('td', 'is-place');
      const badge = profile.badges.some((each) => each.season === line.id);
      if (line.place !== null) place.append(badge ? placeBadge(line.place, line.name) : String(line.place));
      row.append(
        title,
        place,
        node('td', 'is-points', line.rating === null ? '' : formatPoints(line.rating)),
        node('td', 'is-record', line.rating === null ? '' : formatRecord(line.won, line.lost)),
      );
      body.append(row);
    }
    table.append(head, body);
    seasons.replaceChildren(table);
  };
  const paintHeading = (profile: RankedProfileAnswer): void => {
    name = nameOf(profile.player);
    heading.className = 'ranking-heading';
    const details: Node[] = [accountLabel(profile.player, viewer)];
    if (profile.region !== null)
      details.push(node('span', 'ranking-aside-line', copy.regions[profile.region]));
    heading.replaceChildren(...details);
  };

  const show = async (next: number | undefined): Promise<void> => {
    const mine = ++asked;
    const focused = document.activeElement;
    const kept = element.contains(top);
    if (!kept) element.replaceChildren(waiting());
    element.setAttribute('aria-busy', 'true');
    viewer = await context.viewer;
    const answer = await context.api.profile(account, { season: next, viewer: viewer ?? undefined });
    if (mine !== asked || context.closed.aborted) return;
    element.removeAttribute('aria-busy');
    if (!answer.ok) {
      element.replaceChildren(failureNotice(answer.error, () => void show(next), copy.failures.noPlayer));
      return;
    }
    const profile = answer.value;
    if (next === undefined || profile.season?.state === 'running') running = profile.season;
    shown = profile.season?.id;
    paintHeading(profile);
    paintSummary(profile);
    paintSeasons(profile);
    matches.show({ player: account, season: shown }, profile.matches);
    if (!element.contains(top)) element.replaceChildren(top, matchesTitle, matches.element);
    // The pressed row was drawn anew: the focus stays with the season.
    if (kept && focused instanceof HTMLElement && !focused.isConnected)
      seasons.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
  };
  void show(shown);

  return {
    element,
    heading,
    name: () => name,
    scroller: () => element,
    dispose: matches.dispose,
  };
}
