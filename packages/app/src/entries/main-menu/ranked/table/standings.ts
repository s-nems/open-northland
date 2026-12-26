import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedLadderAnswer, RankedLadderQuery, RankedRegion, RankedSeason } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../../dom.js';
import type { RankingContext } from '../context.js';
import { formatAge, formatDay, formatMoment, formatPoints, formatRecord } from '../format.js';
import { emptyPanel, failureNotice, notice, waiting } from '../notice.js';
import { columnHeads, openRowButton, pagedRows, stepRowsByArrow } from '../paged-rows.js';
import { accountLabel, placeMark } from '../player.js';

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
  /** What the server said to the filter the table shows now. */
  readonly onAnswer: (answer: ApiResult<RankedLadderAnswer>) => void;
  readonly clearSearch: () => void;
  /** The player asks again after no answer. */
  readonly retry: () => void;
}

const PERCENT = 100;

/** The games won and lost, with a bar of the one against the other. */
function recordCell({ won, lost }: Pick<Standing, 'won' | 'lost'>): HTMLTableCellElement {
  const cell = node('td', 'is-record');
  const bar = node('i', 'ranking-bar');
  bar.style.setProperty('--won', `${(won / (won + lost)) * PERCENT}%`);
  cell.append(bar, node('span', 'ranking-record', formatRecord(won, lost)));
  return cell;
}

/** The season's table: everybody who played, by points. */
export function standings({ context, seasons, onAnswer, clearSearch, retry }: StandingsDeps) {
  const copy = messages().ranking;
  const frame = node('div', 'ranking-scroll');
  const table = node('table', 'ranking-table ranking-table--standings');
  const head = columnHeads(
    (['place', 'player', 'points', 'record', 'last'] as const).map((column) => [
      column,
      copy.columns[column],
    ]),
  );
  table.append(head);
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
    placeCell.append(placeMark(place, season?.name ?? ''));
    const name = node('td', 'is-player');
    name.append(
      openRowButton(row, accountLabel(player, viewer), () =>
        context.go({ kind: 'profile', account: player.id, season: season?.id }),
      ),
    );
    const last = node('td', 'is-last', formatAge(lastPlayedAt));
    last.title = formatMoment(lastPlayedAt);
    row.append(
      placeCell,
      name,
      node('td', 'is-points', formatPoints(rating)),
      recordCell({ won, lost }),
      last,
    );
    return row;
  };
  const rows = pagedRows<Standing>({
    table,
    scroller: frame,
    load: (offset) => context.api.ladder({ ...query(), offset }),
    row: rowOf,
  });

  const nothing = async (): Promise<HTMLElement> => {
    const { empty } = copy;
    if (season === null) {
      const next = (await seasons()).find(({ state }) => state === 'upcoming');
      return emptyPanel(
        empty.noSeason,
        next === undefined
          ? ''
          : formatMessage(empty.seasonStarts, { season: next.name, date: formatDay(next.startsAt) }),
      );
    }
    if (filter.text !== '') {
      const title = formatMessage(empty.notFound, { text: filter.text });
      return notice(title, '', { label: empty.clear, run: clearSearch });
    }
    return filter.region === null ? emptyPanel(empty.nobody) : notice(empty.nobodyHere);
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
      frame.replaceChildren(failureNotice(answer.error, retry));
      onAnswer(answer);
      return null;
    }
    season = answer.value.season;
    onAnswer(answer);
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
    /** Lays the table around the account's row. */
    async showPlayer(next: StandingsFilter, account: string): Promise<void> {
      filter = next;
      const answer = await ask(account);
      const at = answer?.rows.findIndex(({ player }) => player.id === account) ?? -1;
      if (answer === null || at < 0) return;
      const row = rows.reveal(answer.offset + at);
      // Marked for a moment: a row that was in view already would move nothing.
      row?.classList.add('is-found');
      row?.querySelector<HTMLElement>('.ranking-open')?.focus({ preventScroll: true });
    },
    dispose: rows.dispose,
  };
}
