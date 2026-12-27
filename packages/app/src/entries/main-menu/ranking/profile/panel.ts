import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch, RankedProfileAnswer, RankedStanding } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node, textButton } from '../../dom.js';
import { lastAsked, mapPicture, mapTitle, type RankingContext } from '../context.js';
import { formatPoints, formatRecord } from '../format.js';
import { changeOf } from '../matches/change.js';
import { endingShort } from '../matches/words.js';
import { failureNotice, waiting } from '../notice.js';
import { accountLabel, nameOf } from '../player.js';
import { ratingChart } from './chart.js';
import { ratingPoints } from './chart-model.js';

/** The last matches of the player that are listed. A design value. */
const LAST_MATCHES = 4;

/** A player's place, points and record in a season, each over what it is. */
function figures({ place, rating, won, lost }: RankedStanding): HTMLElement {
  const { columns } = messages().ranking;
  const list = node('dl', 'ranking-figures');
  for (const [label, value] of [
    [columns.place, String(place)],
    [columns.points, formatPoints(rating)],
    [columns.record, formatRecord(won, lost)],
  ] as const) {
    const box = node('div');
    box.append(node('dt', 'network-muted network-small', label), node('dd', '', value));
    list.append(box);
  }
  return list;
}

/** What the reader won and lost against the player; null without a match between them. */
function against({ against: record }: RankedProfileAnswer): HTMLElement | null {
  if (record === null || record.won + record.lost === 0) return null;
  const list = node('dl', 'network-facts');
  const row = node('div');
  row.append(
    node('dt', '', messages().ranking.profile.against),
    // The server counts from the player's side: what they won, the reader lost.
    node('dd', '', formatRecord(record.lost, record.won)),
  );
  list.append(row);
  return list;
}

/** A part of the profile under its title. */
function part(title: string, className: string, lines: readonly HTMLElement[]): HTMLElement {
  const section = node('section');
  const list = node('ul', className);
  for (const line of lines) {
    const item = node('li');
    item.append(line);
    list.append(item);
  }
  section.append(node('h3', 'network-caption', title), list);
  return section;
}

/** Whom the player met in the match, where, and what came of it. */
function matchLine(
  match: RankedMatch,
  account: string,
  maps: ReadonlyMap<string, MapSelectItem>,
  open: ((match: RankedMatch) => void) | null,
): HTMLElement {
  const own = match.players.find(({ id }) => id === account);
  const rival = match.players.find(({ id }) => id !== account);
  const line = open === null ? node('div') : textButton('', '', () => open(match));
  const name = node('bdi', 'ranking-player__name', rival === undefined ? '' : nameOf(rival));
  name.title = name.textContent ?? '';
  const change = own === undefined ? null : changeOf(own);
  line.title = mapTitle(maps, match.map);
  line.append(
    mapPicture(maps, match.map, 'ranking-thumb'),
    name,
    change ?? node('span', 'network-muted network-small', endingShort(match)),
  );
  return line;
}

/** One player's season in the scrolling panel `into`: their standing, its course, the last matches and how the
 *  seasons before went. Without `openMatch` the matches lead nowhere. */
export function profilePanel(
  context: RankingContext,
  into: HTMLElement,
  openMatch: ((match: RankedMatch) => void) | null,
) {
  const copy = messages().ranking;
  const questions = lastAsked(context.closed);
  let painted = false;

  const paint = (
    profile: RankedProfileAnswer,
    maps: ReadonlyMap<string, MapSelectItem>,
    viewer: string | null,
  ): void => {
    const { player, season, standing, history, matches } = profile;
    const name = node('h2', 'ranking-name');
    name.append(accountLabel(player, viewer));
    const parts: HTMLElement[] = [
      name,
      standing === null ? node('p', 'network-muted', copy.empty.unrated) : figures(standing),
    ];
    const record = against(profile);
    if (record !== null) parts.push(record);
    if (standing !== null && history.length > 0)
      parts.push(ratingChart(ratingPoints(history, standing.won + standing.lost)));
    const last = matches.matches
      .slice(0, LAST_MATCHES)
      .map((match) => matchLine(match, player.id, maps, openMatch));
    if (last.length > 0) parts.push(part(copy.profile.recent, 'ranking-lately', last));
    // The ids of seasons grow from one to the next.
    const before = profile.seasons
      .filter(({ season: id }) => season === null || id < season.id)
      .map(({ name, place, rating }) => {
        const line = node('div');
        const result = formatMessage(copy.profile.result, { place, points: formatPoints(rating) });
        line.append(node('span', '', name), node('span', 'network-muted', result));
        return line;
      });
    if (before.length > 0) parts.push(part(copy.profile.seasons, 'ranking-seasons', before));
    into.replaceChildren(...parts);
    into.scrollTop = 0;
  };

  /** Without `season`, the running one. What was shown before stays, dimmed, until the answer is here. */
  const show = async (account: string, season?: number): Promise<void> => {
    const counts = questions.ask();
    if (!painted) into.replaceChildren(waiting());
    into.setAttribute('aria-busy', 'true');
    const viewer = await context.viewer;
    const [answer, maps] = await Promise.all([
      context.api.profile(account, { season, viewer: viewer ?? undefined }),
      context.maps,
    ]);
    if (!counts()) return;
    into.removeAttribute('aria-busy');
    painted = answer.ok;
    if (answer.ok) paint(answer.value, maps, viewer);
    else {
      const retry = (): void => void show(account, season);
      into.replaceChildren(failureNotice(answer.error, retry, copy.failures.noPlayer));
    }
  };
  return { show };
}
