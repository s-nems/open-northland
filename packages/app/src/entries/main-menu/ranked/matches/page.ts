import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { type RankedMatch, type RankedMatchPlayer, rankedOverUnplayed } from '@open-northland/data';
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import { formatSimClock } from '../../../../hud/summary/model.js';
import { node } from '../../dom.js';
import { paintMapThumb } from '../../map-select/card.js';
import { mapTitle, type RankingContext, type RankingPage } from '../context.js';
import { formatLength, formatMoment, formatPoints, formatShare } from '../format.js';
import { failureNotice, waiting } from '../notice.js';
import { playerLabel } from '../player.js';
import { changeOf } from './list.js';
import { replayWatcher } from './replay.js';
import { reportable, reportForm } from './report.js';
import { endingSentence, sidesOf } from './words.js';

const isRelayRegion = (relay: string): relay is keyof ReturnType<typeof messages>['network']['regions'] =>
  Object.hasOwn(messages().network.regions, relay);

/** One match: its map, how it ended, what it did to both players' points, and its replay. */
export function matchPage(context: RankingContext, id: string, known?: RankedMatch): RankingPage {
  const copy = messages().ranking;
  const element = node('div', 'ranking-page ranking-page--match ranking-scroll');
  const heading = node('span');
  let title = '';
  let viewer: string | null = null;
  /** The open report form's way out; null while it is put away. */
  let closeReport: (() => void) | null = null;

  const facts = (match: RankedMatch): HTMLElement => {
    const list = node('dl', 'ranking-facts');
    const fact = (label: string, value: string | null): void => {
      if (value !== null) list.append(node('dt', '', label), node('dd', '', value));
    };
    fact(copy.columns.played, formatMoment(match.startedAt));
    fact(copy.columns.length, formatLength(match));
    fact(copy.match.clock, match.tick === null ? null : formatSimClock(match.tick));
    fact(copy.match.speed, `×${match.speed}`);
    const { regions } = messages().network;
    fact(copy.match.server, isRelayRegion(match.relay) ? regions[match.relay] : match.relay);
    return list;
  };
  const side = (match: RankedMatch, player: RankedMatchPlayer): HTMLElement => {
    const won = player.id === match.winner;
    const box = node('div', `ranking-side${won ? ' is-winner' : ''}`);
    const open = node('button', 'ranking-open');
    open.type = 'button';
    open.append(playerLabel(player, viewer));
    open.addEventListener('click', () =>
      context.go({ kind: 'profile', account: player.id, season: match.season }),
    );
    const about = node('p', 'ranking-aside-line', tribeName(player.nation));
    if (won) about.append(' · ', node('strong', '', copy.match.winner));
    box.append(open, about);
    if (player.before !== null && player.after !== null) {
      const points = node('p', 'ranking-side__points');
      const after = node('strong', '', formatPoints(player.after));
      after.title = copy.columns.points;
      points.append(after, changeOf(player));
      box.append(points);
    }
    return box;
  };
  const actions = (match: RankedMatch): HTMLElement => {
    const box = node('div', 'ranking-match__actions');
    const row = node('div', 'ranking-actions');
    const status = node('p', 'ranking-message');
    status.setAttribute('role', 'status');
    const say = (text: string): void => {
      status.textContent = text;
      status.hidden = text === '';
    };
    say('');
    const watch = node('button', 'main-menu__primary', copy.replay.watch);
    watch.type = 'button';
    const { launch } = context;
    if (!match.recorded || launch === null) {
      watch.disabled = true;
      say(
        match.state === 'running'
          ? copy.replay.later
          : match.recorded
            ? copy.replay.leaveFirst
            : rankedOverUnplayed(match)
              ? copy.replay.unplayed
              : copy.replay.missing,
      );
    } else {
      const play = replayWatcher(launch, context.closed);
      watch.addEventListener('click', () => {
        watch.disabled = true;
        void play(match.id, say).then((problem) => {
          watch.disabled = false;
          if (problem !== null) say(problem);
        });
      });
    }
    row.append(watch);
    box.append(row, status);

    const players = viewer === null ? [] : reportable(match, viewer);
    if (players.length > 0) {
      const report = node('button', 'main-menu__ghost', copy.report.open);
      report.type = 'button';
      report.addEventListener('click', () => {
        const form = reportForm(context.api, match.id, players, {
          onClose: () => closeReport?.(),
          onSent() {
            closeReport?.();
            report.disabled = true;
            say(copy.report.sent);
          },
        });
        // The form stands in for the buttons and what they said.
        closeReport = () => {
          closeReport = null;
          form.replaceWith(row, status);
          report.focus();
        };
        box.replaceChildren(form);
        form.querySelector('input')?.focus({ preventScroll: true });
        form.scrollIntoView({ block: 'nearest' });
      });
      row.append(report);
    }
    return box;
  };
  const paint = (match: RankedMatch, maps: ReadonlyMap<string, MapSelectItem>): void => {
    title = mapTitle(maps, match.map);
    heading.textContent = title;
    const panel = node('div', 'ranking-panel ranking-match');
    const map = maps.get(match.map);
    const picture = node('div', 'main-menu__map-thumb ranking-match__map');
    if (map === undefined) picture.hidden = true;
    else paintMapThumb(picture, map);
    const about = node('div', 'ranking-match__about');
    about.append(picture, facts(match));
    const told = node('div', 'ranking-match__told');
    const sides = node('div', 'ranking-sides');
    sides.append(...sidesOf(match).map((player) => side(match, player)));
    told.append(node('p', 'ranking-match__ending', endingSentence(match)), sides);
    if (match.weight !== null && match.weight < 1) {
      const percent = formatShare(match.weight);
      told.append(node('p', 'ranking-aside-line', formatMessage(copy.match.weight, { percent })));
    }
    told.append(actions(match));
    panel.append(about, told);
    element.replaceChildren(panel);
  };

  const show = async (): Promise<void> => {
    element.replaceChildren(waiting());
    const [answer, maps, self] = await Promise.all([
      known === undefined ? context.api.match(id) : { ok: true as const, value: { match: known } },
      context.maps,
      context.viewer,
    ]);
    if (context.closed.aborted) return;
    viewer = self;
    if (answer.ok) paint(answer.value.match, maps);
    else element.replaceChildren(failureNotice(answer.error, () => void show(), copy.failures.noMatch));
  };
  void show();

  return {
    element,
    heading,
    name: () => title,
    scroller: () => element,
    escape() {
      if (closeReport === null) return false;
      closeReport();
      return true;
    },
  };
}
