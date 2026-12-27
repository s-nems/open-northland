import type { RankedLadderAnswer, RankedSeason } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node, textButton } from '../../dom.js';
import type { RankingContext } from '../context.js';
import { formatAge, formatMoment, formatPoints, formatRecord } from '../format.js';
import { notice } from '../notice.js';
import { pagedTable, type RowPage } from '../paged-table.js';
import { accountLabel, placeMark } from '../player.js';
import { untouchedSeason } from '../season.js';

type Standing = RankedLadderAnswer['rows'][number];

/** Which part of a season's table is listed, and for whom. */
interface StandingsList {
  readonly season: RankedSeason;
  /** Part of a name; everybody without one. */
  readonly text: string;
  readonly viewer: string | null;
}

interface StandingsDeps {
  readonly context: RankingContext;
  readonly pick: (account: string) => void;
  readonly play: () => (() => void) | null;
  readonly clearSearch: () => void;
}

const PERCENT = 100;

/** The games won and lost, with a bar of the one against the other. */
function recordCell({ won, lost }: Pick<Standing, 'won' | 'lost'>): HTMLTableCellElement {
  const cell = node('td', 'is-record');
  const bar = node('i', 'ranking-bar');
  bar.style.setProperty('--won', `${(won / (won + lost)) * PERCENT}%`);
  cell.append(bar, formatRecord(won, lost));
  return cell;
}

/** The season's table: everybody who played, by points. */
export function standings({ context, pick, play, clearSearch }: StandingsDeps) {
  const { columns, empty } = messages().ranking;
  let list: StandingsList | null = null;
  const page = (at: { readonly offset: number } | { readonly around: string }) =>
    context.api.ladder({ season: list?.season.id, q: list?.text, ...at });
  const table = pagedTable<Standing>({
    className: 'is-players',
    columns: [
      { id: 'place', title: columns.place, untitled: true },
      { id: 'player', title: columns.player },
      { id: 'points', title: columns.points },
      { id: 'record', title: columns.record },
      { id: 'last', title: columns.last },
    ],
    load: (offset) => page({ offset }),
    idOf: ({ player }) => player.id,
    cells({ place, rating, won, lost, lastPlayedAt, player }, hold) {
      const placeCell = node('td', 'is-place');
      placeCell.append(placeMark(place, list?.season.name ?? ''));
      const name = node('td', 'is-player');
      name.append(hold(accountLabel(player, list?.viewer ?? null)));
      const last = node('td', 'is-last', formatAge(lastPlayedAt));
      last.title = formatMoment(lastPlayedAt);
      return [
        placeCell,
        name,
        node('td', 'is-points', formatPoints(rating)),
        recordCell({ won, lost }),
        last,
      ];
    },
    pick: ({ player }) => pick(player.id),
    closed: context.closed,
  });
  return {
    ...table,
    /** From the top, or laid around the row of `account` where the list has it. */
    show(next: StandingsList, account: string | null, retry: () => void): Promise<RowPage<Standing> | null> {
      list = next;
      return table.show(page(account === null ? { offset: 0 } : { around: account }), {
        retry,
        empty: () =>
          next.text === ''
            ? untouchedSeason(play())
            : notice({
                title: formatMessage(empty.notFound, { text: next.text }),
                action: textButton('main-menu__ghost', empty.clear, clearSearch),
              }),
      });
    },
  };
}
