import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { RankedMatch, RankedMatchPlayer } from '@open-northland/data';
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import { bonusText } from '../../../../hud/ranked/words.js';
import { formatSimClock } from '../../../../hud/summary/model.js';
import { node, textButton } from '../../dom.js';
import { regionName } from '../../region-name.js';
import { lastAsked, mapPicture, mapTitle, type RankingContext } from '../context.js';
import { formatLength, formatMoment, formatShare } from '../format.js';
import { failureNotice, waiting } from '../notice.js';
import { playerLabel } from '../player.js';
import { changeOf } from './change.js';
import { reportDialog } from './report-dialog.js';
import { endingSentence, endingShort, sidesOf } from './words.js';

/** The sentences of an ending also stand alone, after a finished game; as a fact one has no stop. */
const LAST_STOP = /[.。]$/u;

/** What there is to explain below the facts: why a match has no points yet or at all, or why it has fewer. */
function noteOf(match: RankedMatch): string | null {
  if (match.state !== 'settled') return endingSentence(match);
  if (match.weight === null || match.weight >= 1) return null;
  return formatMessage(messages().ranking.match.weight, { percent: formatShare(match.weight) });
}

/** The other player of the reader's own match, whom they may report; null for anybody else's match and for a
 *  deleted account. */
function rivalOf({ players }: RankedMatch, viewer: string | null): RankedMatchPlayer | null {
  if (!players.some(({ id }) => id === viewer)) return null;
  return players.find(({ id, name }) => id !== viewer && name !== null) ?? null;
}

/** One match, in the panel `into`: its map, who played whom, and how it went. */
export function matchPanel(
  context: RankingContext,
  into: HTMLElement,
  openPlayer: (account: string) => void,
) {
  const copy = messages().ranking;
  const questions = lastAsked(context.closed);
  let closeReport = (): void => undefined;
  context.closed.addEventListener('abort', () => closeReport(), { once: true });

  const side = (match: RankedMatch, player: RankedMatchPlayer): HTMLElement => {
    const box = textButton('ranking-side', '', () => openPlayer(player.id));
    const about = node('span', 'network-muted network-small', tribeName(player.nation));
    if (player.id === match.winner) about.append(' · ', node('span', 'network-ok', copy.match.won));
    const words = node('span', 'ranking-side__words');
    words.append(playerLabel(player, null), about);
    box.append(tribeEmblem(player.nation, 'ranking-side__emblem'), words);
    const change = changeOf(player);
    if (change === null) return box;
    const bonus = bonusText(player.bonus);
    if (bonus !== null) change.append(node('small', 'network-muted', bonus));
    box.append(change);
    return box;
  };
  const facts = (match: RankedMatch): HTMLElement => {
    const list = node('dl', 'network-facts');
    const fact = (label: string, value: string | null): void => {
      if (value === null) return;
      const row = node('div');
      row.append(node('dt', '', label), node('dd', '', value));
      list.append(row);
    };
    const settled = match.state === 'settled';
    fact(copy.columns.ending, settled ? endingSentence(match).replace(LAST_STOP, '') : endingShort(match));
    fact(copy.columns.length, formatLength(match));
    fact(copy.match.clock, match.tick === null ? null : formatSimClock(match.tick));
    fact(messages().networkRanked.room.speed, `×${match.speed}`);
    fact(messages().network.region, regionName(match.relay));
    return list;
  };
  const reporting = (match: RankedMatch, rival: RankedMatchPlayer): readonly HTMLElement[] => {
    const status = node('p', 'network-ok');
    status.setAttribute('role', 'status');
    status.tabIndex = -1;
    const dialog = reportDialog(context.api, match.id, rival, () => {
      open.hidden = true;
      status.textContent = copy.report.sent;
      // The button that held the keyboard is gone.
      status.focus();
    });
    closeReport = dialog.close;
    const open = textButton('network-link', copy.report.open, dialog.open);
    return [open, status];
  };
  const paint = (
    match: RankedMatch,
    maps: ReadonlyMap<string, MapSelectItem>,
    viewer: string | null,
  ): void => {
    const time = node('time', 'network-muted', formatMoment(match.startedAt));
    time.dateTime = match.startedAt;
    const head = node('header');
    head.append(node('h2', '', mapTitle(maps, match.map)), time);
    const note = noteOf(match);
    const rival = rivalOf(match, viewer);
    const about = node('div', 'menu-panel__scroll');
    about.append(
      head,
      ...sidesOf(match).map((player) => side(match, player)),
      facts(match),
      ...(note === null ? [] : [node('p', 'network-muted', note)]),
      ...(rival === null ? [] : reporting(match, rival)),
    );
    into.replaceChildren(mapPicture(maps, match.map, 'ranking-picture'), about);
  };

  /** `known` is the match as a list had it, which may have been decided since. The match shown, or null when
   *  there was no answer or another was asked for meanwhile. */
  const show = async (id: string, known?: RankedMatch): Promise<RankedMatch | null> => {
    const counts = questions.ask();
    closeReport();
    if (known === undefined) into.replaceChildren(waiting());
    const [maps, viewer] = await Promise.all([context.maps, context.viewer]);
    if (!counts()) return null;
    if (known !== undefined) paint(known, maps, viewer);
    if (known?.state === 'settled') return known;
    const answer = await context.api.match(id);
    if (!counts()) return null;
    if (answer.ok) {
      const { match } = answer.value;
      if (match.state !== known?.state) paint(match, maps, viewer);
      return match;
    }
    // What the list knew of it stays.
    if (known !== undefined) return known;
    into.replaceChildren(failureNotice(answer.error, () => void show(id), copy.failures.noMatch));
    return null;
  };
  return { show };
}
