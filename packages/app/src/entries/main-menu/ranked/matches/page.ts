import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch, RankedMatchPlayer } from '@open-northland/data';
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import { formatSimClock } from '../../../../hud/summary/model.js';
import { node } from '../../dom.js';
import { paintMapThumb } from '../../map-select/card.js';
import { mapPreviewUrl, mapPreviewViews } from '../../map-select/model.js';
import { mapTitle, type RankingContext, type RankingPage } from '../context.js';
import { formatLength, formatMoment, formatPoints, formatShare } from '../format.js';
import { failureNotice, waiting } from '../notice.js';
import { card, pageColumns } from '../parts.js';
import { isLongName, nameOf, playerLabel } from '../player.js';
import { bonusOf, changeOf } from './change.js';
import { reportDialog } from './report-dialog.js';
import { endingSentence, sidesOf } from './words.js';

const isRelayRegion = (relay: string): relay is keyof ReturnType<typeof messages>['network']['regions'] =>
  Object.hasOwn(messages().network.regions, relay);

/** Whom the viewer may report: the players of the match but themselves and a deleted account. */
function reportable({ players }: RankedMatch, viewer: string | null): readonly RankedMatchPlayer[] {
  return viewer === null ? [] : players.filter(({ id, name }) => id !== viewer && name !== null);
}

/** One match: who played whom and how it ended, its map, and what it was played under. `known` is the match as a
 *  list had it, which may have been decided since. */
export function matchPage(context: RankingContext, id: string, known?: RankedMatch): RankingPage {
  const copy = messages().ranking;
  const page = pageColumns();
  const heading = node('span');
  let title = '';
  let viewer: string | null = null;
  let closeReport = (): void => undefined;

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
  /** One of the two, as the room before the match showed them. */
  const side = (match: RankedMatch, player: RankedMatchPlayer): HTMLElement => {
    const won = player.id === match.winner;
    const box = node('div', `network-duel__side${won ? ' is-lit' : ''}`);
    const name = node('h2', 'network-duel__name');
    const open = node('button', `network-link${isLongName(nameOf(player)) ? ' is-long' : ''}`);
    open.type = 'button';
    open.append(playerLabel(player, viewer));
    open.addEventListener('click', () =>
      context.go({ kind: 'profile', account: player.id, season: match.season }),
    );
    name.append(open);
    const about = node('p', 'network-duel__about', tribeName(player.nation));
    if (won) about.append(' · ', node('strong', '', copy.match.winner));
    box.append(name, about);
    if (player.after !== null) {
      const after = node('strong', 'network-duel__points', formatPoints(player.after));
      after.title = copy.columns.points;
      const change = changeOf(player);
      change.classList.add('network-duel__status');
      const bonus = bonusOf(player);
      if (bonus !== null) change.append(node('small', '', bonus));
      box.append(after, change);
    }
    return box;
  };
  const duel = (match: RankedMatch): HTMLElement => {
    const box = node('section', 'network-room__card network-duel');
    const [first, second] = sidesOf(match).map((player) => side(match, player));
    const middle = node('div', 'network-duel__middle');
    const versus = node('span', 'network-duel__versus', 'VS');
    versus.setAttribute('aria-hidden', 'true');
    middle.append(versus);
    if (first !== undefined && second !== undefined) box.append(first, middle, second);
    const note = node('p', 'network-duel__note', endingSentence(match));
    if (match.weight !== null && match.weight < 1) {
      const percent = formatShare(match.weight);
      note.append(' ', node('span', '', formatMessage(copy.match.weight, { percent })));
    }
    box.append(note);
    return box;
  };
  const reporting = (match: RankedMatch): readonly HTMLElement[] => {
    const players = reportable(match, viewer);
    if (players.length === 0) return [];
    const open = node('button', 'main-menu__ghost', copy.report.open);
    open.type = 'button';
    const status = node('p', 'ranking-sent');
    status.setAttribute('role', 'status');
    status.tabIndex = -1;
    const { open: show, close } = reportDialog(context.api, match.id, players, () => {
      open.disabled = true;
      status.textContent = copy.report.sent;
      // The button that held the keyboard can not be pressed again.
      status.focus();
    });
    closeReport = close;
    open.addEventListener('click', show);
    return [open, status];
  };
  const paint = (match: RankedMatch, maps: ReadonlyMap<string, MapSelectItem>): void => {
    title = mapTitle(maps, match.map);
    heading.textContent = title;
    const picture = node('div', 'main-menu__map-thumb ranking-map');
    const map = maps.get(match.map);
    const view = map === undefined ? undefined : mapPreviewViews(map).at(-1);
    if (map !== undefined && view !== undefined) {
      paintMapThumb(picture, map, view);
      picture.style.setProperty('--map', `url("${mapPreviewUrl(map, view)}")`);
    }
    const about = card(copy.match.title, 'network-own');
    about.append(facts(match), ...reporting(match));
    page.show([duel(match), picture], [about]);
  };

  const show = async (): Promise<void> => {
    page.say(waiting());
    const [answer, maps, self] = await Promise.all([
      known?.state === 'settled' ? { ok: true as const, value: { match: known } } : context.api.match(id),
      context.maps,
      context.viewer,
    ]);
    if (context.closed.aborted) return;
    viewer = self;
    if (answer.ok) paint(answer.value.match, maps);
    else page.say(failureNotice(answer.error, () => void show(), copy.failures.noMatch));
  };
  void show();

  return {
    element: page.element,
    heading,
    name: () => title,
    scroller: () => page.element,
    dispose: () => closeReport(),
  };
}
