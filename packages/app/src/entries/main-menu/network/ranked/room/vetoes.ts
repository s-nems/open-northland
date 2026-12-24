import { formatMessage, messages } from '@open-northland/i18n';
import { node } from '../../../dom.js';
import { formatPlayed } from '../../hall/model.js';
import { button } from '../../room/controls.js';
import { aboutMaps } from '../map-choice.js';
import { fillMapTile, type PoolMaps } from './map-tiles.js';

/** Marks not confirmed yet go out this long before the relay stops waiting: time for a slow link. */
const LAST_CALL_MS = 1500;
const CLOCK_STEP_MS = 250;

interface VetoBoardDeps {
  readonly maps: PoolMaps;
  readonly send: (struck: readonly string[]) => void;
  readonly now?: () => number;
}

interface Tile {
  readonly mapId: string;
  readonly button: HTMLButtonElement;
  readonly state: HTMLElement;
}

/** The pool to strike maps from, in secret: what is marked here is told to the relay alone. */
export function vetoBoard({ maps, send, now = () => performance.now() }: VetoBoardDeps) {
  const copy = messages().networkRanked.vetoes;
  const root = node('section', 'network-room__card network-vetoes');
  const title = node('h3', '', copy.title);
  title.tabIndex = -1;
  const clock = node('p', 'network-vetoes__clock');
  const time = node('time');
  clock.append(node('span', 'network-room__muted', copy.timeLeft), time);
  const head = node('header', 'network-vetoes__head');
  head.append(title, clock);
  const rule = node('p', 'network-room__muted');
  const grid = node('div', 'network-pool');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', copy.title);
  const count = node('p', 'network-vetoes__count');
  count.setAttribute('role', 'status');
  const none = button(copy.none, () => finish([]));
  const confirm = button(copy.confirm, () => finish([...struck]));
  const actions = node('div', 'network-vetoes__actions');
  const words = node('div', 'network-vetoes__words');
  const timeUp = node('p', 'network-room__muted', copy.timeUp);
  words.append(count, timeUp);
  actions.append(words, none, confirm);
  root.append(head, rule, grid);

  let struck: ReadonlySet<string> = new Set();
  let tiles: readonly Tile[] = [];
  let most = 0;
  let endsAt: number | null = null;
  /** Sent, by this board or, as the relay says, before it. */
  let final = false;

  function finish(choice: readonly string[]): void {
    if (final) return;
    final = true;
    struck = new Set(choice);
    paint();
    send(choice);
  }
  function toggle(mapId: string): void {
    const next = new Set(struck);
    if (!next.delete(mapId) && next.size < most) next.add(mapId);
    struck = next;
    paint();
  }
  function paint(): void {
    for (const tile of tiles) {
      const out = struck.has(tile.mapId);
      tile.button.setAttribute('aria-pressed', String(out));
      tile.button.disabled = final || (!out && struck.size >= most);
      tile.state.textContent = out ? copy.struck : copy.inDraw;
    }
    root.classList.toggle('is-final', final);
    count.textContent = final ? copy.sent : formatMessage(copy.count, { count: struck.size, most });
    timeUp.hidden = final;
    none.hidden = final;
    confirm.hidden = final;
    confirm.disabled = struck.size === 0;
  }
  function tick(): void {
    if (endsAt === null) return;
    const left = Math.max(0, endsAt - now());
    // Rounded up, so the clock reaches nought as the time does.
    time.textContent = formatPlayed(Math.ceil(left / 1000) * 1000);
    if (left <= LAST_CALL_MS && !final && struck.size > 0) finish([...struck]);
  }
  const timer = setInterval(tick, CLOCK_STEP_MS);
  return {
    root,
    /** The player's answer, for a place that stays in view however far the pool reaches. */
    actions,
    focus: () => title.focus(),
    /** The phase begins: a board without marks over `pool`. */
    open(pool: readonly string[], limit: number): void {
      struck = new Set();
      final = false;
      most = limit;
      rule.textContent = aboutMaps(copy.most, limit);
      tiles = pool.map((mapId) => {
        const tile = node('button', 'network-pool__tile');
        tile.type = 'button';
        fillMapTile(tile, mapId, maps);
        const state = node('span', 'network-pool__state');
        tile.append(state);
        tile.addEventListener('click', () => toggle(mapId));
        return { mapId, button: tile, state };
      });
      grid.replaceChildren(...tiles.map((tile) => tile.button));
      paint();
    },
    update(phaseEndsAt: number | null, sent: boolean): void {
      endsAt = phaseEndsAt;
      if (sent && !final) {
        final = true;
        paint();
      }
      tick();
    },
    dispose: () => clearInterval(timer),
  };
}
