import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch, RankedMatchPlayer, RankedSeason } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import { mapPicture, mapTitle, type RankingContext } from '../context.js';
import { formatAge, formatMoment } from '../format.js';
import { pagedTable, type RowPage } from '../paged-table.js';
import { playerLabel } from '../player.js';
import { untouchedSeason } from '../season.js';
import { changeOf } from './change.js';
import { endingShort, sidesOf } from './words.js';

interface MatchListDeps {
  readonly context: RankingContext;
  readonly pick: (match: RankedMatch) => void;
  readonly play: () => (() => void) | null;
}

/** The matches of a season, the latest first. */
export function matchList({ context, pick, play }: MatchListDeps) {
  const { columns } = messages().ranking;
  let season: RankedSeason | null = null;
  let maps: ReadonlyMap<string, MapSelectItem> = new Map();

  const page = async (offset: number): Promise<ApiResult<RowPage<RankedMatch>>> => {
    const [answer, listed] = await Promise.all([
      context.api.matches({ season: season?.id, offset }),
      context.maps,
    ]);
    maps = listed;
    return answer.ok ? { ok: true, value: { ...answer.value, rows: answer.value.matches } } : answer;
  };
  const sideOf = (player: RankedMatchPlayer): HTMLElement => {
    const change = changeOf(player);
    // No badge on the reader's own name: both columns are full of names already.
    return playerLabel(player, null, ...(change === null ? [] : [change]));
  };
  const sideCells = (match: RankedMatch): readonly HTMLTableCellElement[] => {
    if (match.winner !== null)
      return sidesOf(match).map((player) => {
        const cell = node('td', player.id === match.winner ? 'is-side is-winner' : 'is-side');
        cell.append(sideOf(player));
        return cell;
      });
    // Nobody won, so neither stands under the title of the winner or of the loser.
    const both = node('td', 'is-side is-both');
    both.colSpan = 2;
    both.append(...match.players.flatMap((player, at) => [...(at === 0 ? [] : ['-']), sideOf(player)]));
    return [both];
  };
  const table = pagedTable<RankedMatch>({
    className: 'is-matches',
    columns: [
      { id: 'map', title: columns.map },
      { id: 'side', title: columns.winner },
      { id: 'side', title: columns.loser },
      { id: 'ending', title: columns.ending },
      { id: 'last', title: columns.when },
    ],
    load: page,
    idOf: ({ id }) => id,
    cells(match, hold) {
      const title = mapTitle(maps, match.map);
      const map = node('td', 'is-map');
      const known = maps.has(match.map);
      const button = hold(known ? mapPicture(maps, match.map, 'ranking-thumb') : new Text(title));
      button.setAttribute('aria-label', title);
      map.title = title;
      map.append(button);
      const at = match.endedAt ?? match.startedAt;
      const last = node('td', 'is-last', formatAge(at));
      last.title = formatMoment(at);
      return [map, ...sideCells(match), node('td', 'is-ending', endingShort(match)), last];
    },
    pick,
    closed: context.closed,
  });
  return {
    ...table,
    show(next: RankedSeason, retry: () => void): Promise<RowPage<RankedMatch> | null> {
      season = next;
      return table.show(page(0), { retry, empty: () => untouchedSeason(play()) });
    },
  };
}
