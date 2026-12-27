import { messages } from '@open-northland/i18n';
import type { RankedResultModel, RankedVerdict } from '../../../../../hud/ranked/result.js';
import { node } from '../../../dom.js';

/** How the match of this room ended, for the players who still talk in it. */
export function matchCard() {
  const root = node('section', 'network-room__card network-match');
  const title = node('h3');
  title.tabIndex = -1;
  const outcome = node('p');
  outcome.setAttribute('role', 'status');
  const points = node('p', 'network-room__muted');
  root.append(node('p', 'network-room__muted', messages().rankedGame.result.over), title, outcome, points);
  return {
    root,
    focus: () => title.focus(),
    update(result: RankedResultModel | null): void {
      root.dataset.verdict = result?.verdict ?? '';
      title.textContent = result === null ? '' : verdictText(result.verdict);
      outcome.textContent = result?.sentence ?? '';
      points.textContent = result?.note ?? '';
      points.hidden = points.textContent === '';
    },
  };
}

function verdictText(verdict: RankedVerdict): string {
  const { ranking, rankedGame } = messages();
  switch (verdict) {
    case 'won':
      return ranking.results.won;
    case 'lost':
      return ranking.results.lost;
    case 'noResult':
      return rankedGame.result.noResult;
    case 'checking':
      return rankedGame.result.checking;
  }
}
