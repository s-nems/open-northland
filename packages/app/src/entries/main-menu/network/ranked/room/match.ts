import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch, RankedPlayer } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import type { RankedResultModel, RankedVerdict } from '../../../../../hud/ranked/result.js';
import { formatSimClock } from '../../../../../hud/summary/model.js';
import { node, textButton } from '../../../dom.js';
import { paintMapThumb } from '../../../map-select/card.js';
import { formatLength } from '../../../ranking/format.js';
import type { ReportDialog } from '../../../ranking/matches/report-dialog.js';

/** What the accounts server is asked about a match that is over. */
export interface MatchDesk {
  /** Null while it knows nothing of the match. */
  readonly match: (id: string) => Promise<RankedMatch | null>;
  readonly report: (id: string, player: Pick<RankedPlayer, 'id' | 'name'>, sent: () => void) => ReportDialog;
}

interface MatchView {
  readonly result: RankedResultModel;
  readonly speed: number;
  readonly map: { readonly title: string; readonly item: MapSelectItem | null };
  /** Whose fault it may have been; null once nobody is left to tell of. */
  readonly opponent: Pick<RankedPlayer, 'id' | 'name'> | null;
}

/** How the match of this room ended, for the players who still talk in it: the map in the players' part of the room,
 *  and the facts in its panel. */
export function matchCard(desk: MatchDesk) {
  const { ranking, networkRanked } = messages();
  const played = node('section', 'menu-panel network-played');
  const picture = node('div', 'main-menu__map-thumb');
  const title = node('h2');
  played.append(picture, title);
  const facts = node('section', 'network-match');
  const list = node('dl', 'network-facts');
  const note = node('p', 'network-muted');
  const status = node('p', 'network-ok');
  status.setAttribute('role', 'status');
  status.tabIndex = -1;
  const report = textButton('network-link', ranking.report.open, () => dialog?.open());
  facts.append(list, note, report, status);
  let dialog: ReportDialog | null = null;
  let drawn: MapSelectItem | null = null;
  let shown = '';
  let told: RankedMatch | null = null;
  let asked = '';
  let last: MatchView | null = null;

  /** Asks for the times of the match each time more became of it, until the accounts server has them. */
  async function ask({ matchId, verdict, note }: RankedResultModel): Promise<void> {
    const mine = `${matchId} ${verdict} ${note}`;
    if (mine === asked || told?.id === matchId) return;
    asked = mine;
    const match = await desk.match(matchId);
    if (match === null || mine !== asked) return;
    told = match;
    paint();
  }
  function paint(): void {
    if (last === null) return;
    const { result, speed, map, opponent } = last;
    title.textContent = map.title;
    if (map.item !== drawn) {
      drawn = map.item;
      if (drawn === null) picture.replaceChildren();
      else paintMapThumb(picture, drawn);
    }
    const known = told?.id === result.matchId ? told : null;
    const rows: readonly (readonly [string, string | null])[] = [
      [ranking.columns.ending, result.sentence],
      [ranking.columns.length, known === null ? null : formatLength(known)],
      [ranking.match.clock, known?.tick == null ? null : formatSimClock(known.tick)],
      [networkRanked.room.speed, `×${speed}`],
    ];
    const key = JSON.stringify([rows, result.note]);
    if (key !== shown) {
      shown = key;
      list.replaceChildren(
        ...rows.flatMap(([name, value]) => {
          if (value === null) return [];
          const row = node('div');
          row.append(node('dt', '', name), node('dd', '', value));
          return [row];
        }),
      );
      note.textContent = result.note ?? '';
      note.hidden = note.textContent === '';
    }
    if (opponent !== null && dialog === null)
      dialog = desk.report(result.matchId, opponent, () => {
        report.hidden = true;
        status.textContent = ranking.report.sent;
        status.focus();
      });
    report.hidden = dialog === null || status.textContent !== '';
  }
  return {
    played,
    facts,
    update(view: MatchView | null): void {
      if (view !== null && last?.result.matchId !== view.result.matchId) {
        dialog = null;
        status.textContent = '';
      }
      last = view;
      if (view === null) return;
      paint();
      void ask(view.result);
    },
    dispose(): void {
      asked = '';
      dialog?.close();
    },
  };
}

export function verdictText(verdict: RankedVerdict): string {
  const { networkRanked, rankedGame } = messages();
  switch (verdict) {
    case 'won':
      return networkRanked.rules.win;
    case 'lost':
      return networkRanked.rules.loss;
    case 'noResult':
      return rankedGame.result.noResult;
    case 'checking':
      return rankedGame.result.checking;
  }
}
