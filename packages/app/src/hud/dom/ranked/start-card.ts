import { messages } from '@open-northland/i18n';
import { element } from '@open-northland/ui/parts/dom';
import type { BannerContent } from './banner.js';
import './ranked.css';

export interface StartCardPlayer {
  readonly nick: string;
  readonly nation: string;
  /** Null while nobody told them. */
  readonly points: string | null;
  /** CSS colour of the seat. */
  readonly color: string;
  /** How far the player's game is, or that it is ready; null once the game stands. */
  readonly status: string | null;
}

export interface StartCardContent {
  /** The line over the map's name. */
  readonly kicker: string;
  readonly map: string;
  readonly players: readonly StartCardPlayer[];
  /** How the map is won; null until its script is read. */
  readonly goal: string | null;
  /** Seconds until the game runs; null before both players are ready. */
  readonly seconds: number | null;
  /** The player the start waits for and what can be done about it; null while it is on its way. */
  readonly hold: BannerContent | null;
}

/** What a ranked match opens with, over the loading screen and then over the standing world: the map, the
 *  two players and how the map is won. Its buttons alone take the pointer, so the player looks around under
 *  it. */
export interface StartCard {
  /** Null takes the card down until the next content. */
  show(content: StartCardContent | null): void;
  dispose(): void;
}

export function mountStartCard(): StartCard {
  const copy = messages().rankedGame.start;
  const root = element('section', 'on-ranked-start');
  root.hidden = true;
  const kicker = element('p', 'on-ranked-start__kicker');
  const map = element('h2', 'on-ranked-start__map');
  const players = element('div', 'on-ranked-start__players');
  const goal = element('p', 'on-ranked-start__goal');
  const foot = element('div', 'on-ranked-start__foot');
  const label = element('p', 'on-ranked-start__label');
  // The number ticks every second, so a screen reader hears the sentence beside it alone.
  const count = element('p', 'on-ranked-start__count');
  count.setAttribute('aria-hidden', 'true');
  const detail = element('p', 'on-ranked-start__detail');
  const actions = element('div', 'on-ranked-start__actions');
  foot.append(label, count, detail, actions);
  for (const spoken of [goal, label]) spoken.setAttribute('role', 'status');
  root.append(kicker, map, players, goal, foot);
  document.body.append(root);
  let shown = '';
  /** The hold whose buttons stand: they stay while its times move, so a click is not lost to a new one. */
  let held: string | null = null;

  const holdUp = (hold: BannerContent | null): void => {
    detail.textContent = hold?.detail ?? '';
    detail.hidden = hold === null || hold.detail === null;
    const key = hold?.key ?? null;
    if (key === held) return;
    held = key;
    actions.replaceChildren(
      ...(hold?.actions ?? []).map(({ label: name, primary, run }) => {
        const node = element('button', primary ? 'is-primary' : '');
        node.type = 'button';
        node.textContent = name;
        node.addEventListener('click', run);
        return node;
      }),
    );
    actions.hidden = actions.childElementCount === 0;
  };
  holdUp(null);
  actions.hidden = true;
  const side = (player: StartCardPlayer): HTMLElement => {
    const box = element('div', 'on-ranked-start__player');
    const nick = element('strong', 'on-ranked-start__nick');
    const swatch = element('span', 'on-ranked-start__swatch');
    swatch.style.background = player.color;
    const name = element('bdi', '');
    name.textContent = player.nick;
    nick.append(swatch, name);
    const about = element('span', 'on-ranked-start__about');
    about.textContent = player.nation;
    box.append(nick, about);
    for (const [className, text] of [
      ['on-ranked-start__points', player.points],
      ['on-ranked-start__status', player.status],
    ] as const) {
      if (text === null) continue;
      const line = element('span', className);
      line.textContent = text;
      box.append(line);
    }
    return box;
  };

  return {
    show(content) {
      const next = content === null ? '' : JSON.stringify(content);
      if (next === shown) return;
      shown = next;
      root.hidden = content === null;
      if (content === null) return;
      kicker.textContent = content.kicker;
      map.textContent = content.map;
      const versus = element('span', 'on-ranked-start__versus');
      versus.textContent = copy.versus;
      const [first, second] = content.players.map(side);
      players.replaceChildren(
        ...(first === undefined ? [] : [first]),
        ...(second === undefined ? [] : [versus, second]),
      );
      const text = content.goal ?? '';
      if (goal.textContent !== text) goal.textContent = text;
      goal.hidden = content.goal === null;
      const line = content.hold?.title ?? (content.seconds === null ? copy.waiting : copy.startsIn);
      if (label.textContent !== line) label.textContent = line;
      count.hidden = content.seconds === null;
      count.textContent = String(content.seconds ?? '');
      holdUp(content.hold);
    },
    dispose: () => root.remove(),
  };
}
