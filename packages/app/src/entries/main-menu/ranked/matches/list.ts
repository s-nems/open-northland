import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch, RankedMatchesAnswer, RankedMatchPlayer } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import { mapTitle, type RankingContext } from '../context.js';
import { formatChange, formatLength, formatMoment } from '../format.js';
import { failureNotice, notice, waiting } from '../notice.js';
import { openRowButton, pagedRows, type RowPage, stepRowsByArrow } from '../paged-rows.js';
import { playerLabel } from '../player.js';
import { endingShort, sidesOf } from './words.js';

export interface MatchListQuery {
  /** Every season without one. */
  readonly season?: number | undefined;
  readonly player?: string | undefined;
}

export interface MatchListDeps {
  readonly context: RankingContext;
  readonly onCount?: (total: number | null) => void;
  /** Whose matches they are: each row then tells that player's result and who the other was. */
  readonly of?: string;
  /** What scrolls the list where it stands in a longer page; its own frame without one. */
  readonly scroller?: HTMLElement;
}

/** The change of a player's points with its sign; empty where the match moved none. */
export function changeOf({ before, after }: Pick<RankedMatchPlayer, 'before' | 'after'>): HTMLElement {
  if (before === null || after === null) return node('span', 'ranking-change');
  const way = after > before ? 'is-gain' : after < before ? 'is-loss' : '';
  return node('span', `ranking-change ${way}`.trimEnd(), formatChange(before, after));
}

/** Matches, the latest first. A press on one opens it. */
export function matchList({ context, onCount, of, scroller }: MatchListDeps) {
  const copy = messages().ranking;
  const element = node('div', scroller === undefined ? 'ranking-panel ranking-scroll' : 'ranking-panel');
  const table = node(
    'table',
    `ranking-table ${of === undefined ? 'ranking-table--matches' : 'ranking-table--own'}`,
  );
  stepRowsByArrow(table);
  const columns: readonly (readonly [string, string])[] = [
    ['played', copy.columns.played],
    ['map', copy.columns.map],
    ...(of === undefined
      ? ([['players', messages().network.players]] as const)
      : ([
          ['result', copy.columns.result],
          ['player', copy.columns.opponent],
        ] as const)),
    ['ending', copy.columns.ending],
    ['length', copy.columns.length],
  ];
  const headRow = node('tr');
  for (const [column, title] of columns) {
    const cell = node('th', `is-${column}`, title);
    cell.scope = 'col';
    headRow.append(cell);
  }
  const head = node('thead');
  head.append(headRow);
  table.append(head);

  let query: MatchListQuery = {};
  let maps: ReadonlyMap<string, MapSelectItem> = new Map();
  let viewer: string | null = null;
  let asked = 0;

  const players = (match: RankedMatch): readonly HTMLElement[] => {
    if (of === undefined) {
      const cell = node('td', 'is-players');
      const pair = node('div', 'ranking-pair');
      for (const player of sidesOf(match)) {
        const side = node('span', `ranking-pair__side${player.id === match.winner ? ' is-winner' : ''}`);
        side.append(playerLabel(player, viewer), changeOf(player));
        if (player.id === match.winner) side.append(node('span', 'ranking-aside', copy.match.winner));
        pair.append(side);
      }
      cell.append(pair);
      return [cell];
    }
    const own = match.players.find(({ id }) => id === of);
    const other = match.players.find(({ id }) => id !== of);
    const result = node('td', 'is-result');
    if (match.winner !== null && own !== undefined) {
      const won = match.winner === of;
      result.append(
        node('span', won ? 'is-won' : 'is-lost', won ? copy.results.won : copy.results.lost),
        changeOf(own),
      );
    }
    const opponent = node('td', 'is-player');
    if (other !== undefined) opponent.append(playerLabel(other, viewer));
    return [result, opponent];
  };
  const rowOf = (match: RankedMatch): HTMLTableRowElement => {
    const row = node('tr', match.state === 'settled' ? '' : 'is-unsettled');
    const played = node('td', 'is-played');
    const time = node('time', '', formatMoment(match.startedAt));
    time.dateTime = match.startedAt;
    played.append(openRowButton(row, time, () => context.go({ kind: 'match', id: match.id, known: match })));
    const title = mapTitle(maps, match.map);
    const map = node('td', 'is-map', title);
    map.title = title;
    row.append(
      played,
      map,
      ...players(match),
      node('td', 'is-ending', endingShort(match)),
      node('td', 'is-length', formatLength(match) ?? ''),
    );
    return row;
  };
  const pageOf = ({ total, offset, matches }: RankedMatchesAnswer): RowPage<RankedMatch> => ({
    total,
    offset,
    rows: matches,
  });
  const rows = pagedRows<RankedMatch>({
    table,
    scroller: scroller ?? element,
    columns: columns.length,
    async load(offset) {
      const answer = await context.api.matches({ ...query, offset });
      return answer.ok ? { ok: true, value: pageOf(answer.value) } : answer;
    },
    row: rowOf,
  });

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
    element.removeAttribute('aria-busy');
    maps = listed;
    viewer = self;
    if (!answer.ok) {
      onCount?.(null);
      element.replaceChildren(failureNotice(answer.error, () => void show(next)));
      return;
    }
    onCount?.(answer.value.total);
    if (answer.value.total === 0) {
      element.replaceChildren(notice(copy.empty.noMatches));
      return;
    }
    if (!element.contains(table)) element.replaceChildren(table);
    if (scroller === undefined) element.scrollTop = 0;
    rows.show(pageOf(answer.value));
  };

  return {
    element,
    show: (next: MatchListQuery, first?: RankedMatchesAnswer): void => void show(next, first),
    dispose: rows.dispose,
  };
}
