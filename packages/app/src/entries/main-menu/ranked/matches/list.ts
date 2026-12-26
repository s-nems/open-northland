import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch, RankedMatchesAnswer, RankedMatchPlayer } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import { paintMapThumb } from '../../map-select/card.js';
import { mapPreviewViews } from '../../map-select/model.js';
import { mapTitle, type RankingContext } from '../context.js';
import { formatMoment, formatPoints } from '../format.js';
import { emptyPanel, type Failure, failureNotice, waiting } from '../notice.js';
import { columnHeads, openRowButton, pagedRows, type RowPage, stepRowsByArrow } from '../paged-rows.js';
import { playerLabel } from '../player.js';
import { changeOf } from './change.js';
import { endingShort, sidesOf } from './words.js';

export interface MatchListQuery {
  /** Every season without one. */
  readonly season?: number | undefined;
  readonly player?: string | undefined;
}

export interface MatchListDeps {
  readonly context: RankingContext;
  /** Whose matches they are: each row then tells that player's result and who the other was. */
  readonly of?: string;
}

/** Matches, the latest first. A press on one opens it. */
export function matchList({ context, of }: MatchListDeps) {
  const copy = messages().ranking;
  const element = node('div', 'ranking-scroll');
  const table = node('table', 'ranking-table ranking-table--matches');
  const { columns: heads } = copy;
  table.append(
    columnHeads([
      ['map', heads.map],
      ['side', of === undefined ? messages().network.players : heads.result],
      ['side', of === undefined ? '' : heads.opponent],
      ['ending', heads.ending],
    ]),
  );
  stepRowsByArrow(table);

  let query: MatchListQuery = {};
  let maps: ReadonlyMap<string, MapSelectItem> = new Map();
  let viewer: string | null = null;
  let asked = 0;

  /** A player over the points the match left them with; `who` stands in for the name. */
  const sideCell = (match: RankedMatch, player: RankedMatchPlayer, who?: string): HTMLTableCellElement => {
    const won = player.id === match.winner;
    const cell = node('td', `is-side${won ? ' is-winner' : ''}`);
    cell.append(who === undefined ? playerLabel(player, viewer) : node('span', 'ranking-player__name', who));
    if (won && who === undefined) cell.append(node('span', 'ranking-aside', copy.match.winner));
    if (player.after !== null) {
      const points = node('p', 'ranking-under', formatPoints(player.after));
      points.append(' ', changeOf(player));
      cell.append(points);
    }
    return cell;
  };
  const sideCells = (match: RankedMatch): readonly HTMLElement[] => {
    if (of === undefined) return sidesOf(match).map((player) => sideCell(match, player));
    const { results } = copy;
    const result = match.winner === null ? '' : match.winner === of ? results.won : results.lost;
    return [...match.players]
      .sort((a, b) => Number(b.id === of) - Number(a.id === of))
      .map((player) => sideCell(match, player, player.id === of ? result : undefined));
  };
  const rowOf = (match: RankedMatch): HTMLTableRowElement => {
    const row = node('tr', match.state === 'settled' ? '' : 'is-unsettled');
    const title = mapTitle(maps, match.map);
    const about = node('span', 'ranking-match-of');
    const picture = node('span', 'main-menu__map-thumb');
    const item = maps.get(match.map);
    if (item !== undefined) paintMapThumb(picture, item, mapPreviewViews(item).at(-1));
    const time = node('time', 'ranking-under', formatMoment(match.startedAt));
    time.dateTime = match.startedAt;
    const words = node('span');
    words.append(node('span', 'ranking-match-of__map', title), time);
    about.append(picture, words);
    const map = node('td', 'is-map');
    map.title = title;
    map.append(openRowButton(row, about, () => context.go({ kind: 'match', id: match.id, known: match })));
    row.append(map, ...sideCells(match), node('td', 'is-ending', endingShort(match)));
    return row;
  };
  const pageOf = ({ total, offset, matches }: RankedMatchesAnswer): RowPage<RankedMatch> => ({
    total,
    offset,
    rows: matches,
  });
  const rows = pagedRows<RankedMatch>({
    table,
    scroller: element,
    async load(offset) {
      const answer = await context.api.matches({ ...query, offset });
      return answer.ok ? { ok: true, value: pageOf(answer.value) } : answer;
    },
    row: rowOf,
  });

  /** Says that there is no answer, and with `retry` asks again for whatever is to be listed. */
  const fail = (error: Failure, retry: () => void): void => {
    asked++;
    element.removeAttribute('aria-busy');
    element.replaceChildren(
      failureNotice(error, () => {
        element.replaceChildren(waiting());
        retry();
      }),
    );
  };
  /** `first` when the caller has the first page already. */
  const show = async (next: MatchListQuery, first?: RankedMatchesAnswer): Promise<void> => {
    query = next;
    const mine = ++asked;
    if (first === undefined && !element.contains(table)) element.replaceChildren(waiting());
    element.setAttribute('aria-busy', 'true');
    const [answer, listed, self] = await Promise.all([
      first === undefined ? context.api.matches(next) : { ok: true as const, value: first },
      context.maps,
      context.viewer,
    ]);
    if (mine !== asked || context.closed.aborted) return;
    if (!answer.ok) {
      fail(answer.error, () => void show(next));
      return;
    }
    element.removeAttribute('aria-busy');
    maps = listed;
    viewer = self;
    if (answer.value.total === 0) {
      element.replaceChildren(emptyPanel(copy.empty.noMatches));
      return;
    }
    if (!element.contains(table)) element.replaceChildren(table);
    element.scrollTop = 0;
    rows.show(pageOf(answer.value));
  };

  return {
    element,
    show: (next: MatchListQuery, first?: RankedMatchesAnswer): void => void show(next, first),
    fail,
    dispose: rows.dispose,
  };
}
