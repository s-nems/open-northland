import type { RankedLadderAnswer, RankedLadderQuery, RankedRegion, RankedSeason } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import type { RankingContext } from '../context.js';
import { formatDay, formatLastPlayed, formatMoment, formatPoints, formatRecord } from '../format.js';
import { failureNotice, notice, waiting } from '../notice.js';
import { openRowButton, pagedRows, stepRowsByArrow } from '../paged-rows.js';
import { accountLabel, BADGE_PLACES, placeBadge } from '../player.js';

type Standing = RankedLadderAnswer['rows'][number];

/** What the player narrows the table to. */
export interface StandingsFilter {
  /** Null for the running season. */
  readonly season: number | null;
  readonly region: RankedRegion | null;
  readonly text: string;
}

export interface StandingsDeps {
  readonly context: RankingContext;
  /** Every season the server has, none when it did not say. */
  readonly seasons: () => Promise<readonly RankedSeason[]>;
  readonly onCount: (total: number | null) => void;
  readonly clearSearch: () => void;
  /** The player asks again after no answer. */
  readonly retry: () => void;
}

const COLUMNS = ['place', 'player', 'points', 'record', 'last'] as const;

function head(): HTMLTableSectionElement {
  const copy = messages().ranking.columns;
  const row = node('tr');
  row.append(
    ...COLUMNS.map((column) => {
      const cell = node('th', `is-${column}`, copy[column]);
      cell.scope = 'col';
      return cell;
    }),
  );
  const section = node('thead');
  section.append(row);
  return section;
}

/** The season's table: everybody who played, by points. */
export function standings({ context, seasons, onCount, clearSearch, retry }: StandingsDeps) {
  const copy = messages().ranking;
  const frame = node('div', 'ranking-panel ranking-scroll');
  const table = node('table', 'ranking-table ranking-table--standings');
  table.append(head());
  stepRowsByArrow(table);
  let filter: StandingsFilter = { season: null, region: null, text: '' };
  let season: RankedSeason | null = null;
  let viewer: string | null = null;
  let asked = 0;

  const query = (): RankedLadderQuery => ({
    season: filter.season ?? undefined,
    region: filter.region ?? undefined,
    q: filter.text,
  });
  const rowOf = ({ place, rating, won, lost, lastPlayedAt, player }: Standing): HTMLTableRowElement => {
    const row = node('tr', player.id === viewer ? 'is-own' : '');
    const placeCell = node('td', 'is-place');
    const honoured = season?.state === 'final' && place <= BADGE_PLACES;
    placeCell.append(honoured ? placeBadge(place, season?.name ?? '') : String(place));
    const name = node('td', 'is-player');
    name.append(
      openRowButton(row, accountLabel(player, viewer), () =>
        context.go({ kind: 'profile', account: player.id, season: season?.id }),
      ),
    );
    const last = node('td', 'is-last', formatLastPlayed(lastPlayedAt));
    last.title = formatMoment(lastPlayedAt);
    row.append(
      placeCell,
      name,
      node('td', 'is-points', formatPoints(rating)),
      node('td', 'is-record', formatRecord(won, lost)),
      last,
    );
    return row;
  };
  const rows = pagedRows<Standing>({
    table,
    scroller: frame,
    columns: COLUMNS.length,
    load: (offset) => context.api.ladder({ ...query(), offset }),
    row: rowOf,
  });

  const nothing = async (): Promise<HTMLElement> => {
    const { empty } = copy;
    if (season === null) {
      const next = (await seasons()).find(({ state }) => state === 'upcoming');
      return notice(
        empty.noSeason,
        next === undefined
          ? empty.noSeasonHint
          : formatMessage(empty.seasonStarts, { season: next.name, date: formatDay(next.startsAt) }),
      );
    }
    if (filter.text !== '') {
      const title = formatMessage(empty.notFound, { text: filter.text });
      return notice(title, '', { label: empty.clear, run: clearSearch });
    }
    return filter.region === null ? notice(empty.nobody, empty.nobodyHint) : notice(empty.nobodyHere);
  };

  /** The rows of before stay, dimmed, until the answer is here. */
  const ask = async (around?: string): Promise<RankedLadderAnswer | null> => {
    const mine = ++asked;
    if (!frame.contains(table)) frame.replaceChildren(waiting());
    frame.setAttribute('aria-busy', 'true');
    const answer = await context.api.ladder(around === undefined ? query() : { ...query(), around });
    const overtaken = (): boolean => mine !== asked || context.closed.aborted;
    if (overtaken()) return null;
    frame.removeAttribute('aria-busy');
    if (!answer.ok) {
      onCount(null);
      frame.replaceChildren(failureNotice(answer.error, retry));
      return null;
    }
    season = answer.value.season;
    onCount(season === null ? null : answer.value.total);
    if (answer.value.total === 0) {
      const empty = await nothing();
      if (!overtaken()) frame.replaceChildren(empty);
      return answer.value;
    }
    if (!frame.contains(table)) frame.replaceChildren(table);
    frame.scrollTop = 0;
    rows.show(answer.value);
    return answer.value;
  };

  void context.viewer.then((id) => {
    if (id === null || context.closed.aborted) return;
    viewer = id;
    rows.repaint();
  });

  return {
    element: frame,
    show(next: StandingsFilter): void {
      filter = next;
      void ask();
    },
    /** Lays the table around the account; false when it has no row in this season. */
    async showPlayer(next: StandingsFilter, account: string): Promise<boolean | null> {
      filter = next;
      const answer = await ask(account);
      if (answer === null) return null;
      const at = answer.rows.findIndex(({ player }) => player.id === account);
      if (at < 0) return false;
      const row = rows.reveal(answer.offset + at);
      // Marked for a moment: a row that was in view already would move nothing.
      row?.classList.add('is-found');
      row?.querySelector<HTMLElement>('.ranking-open')?.focus({ preventScroll: true });
      return true;
    },
    season: () => season,
    dispose: rows.dispose,
  };
}
