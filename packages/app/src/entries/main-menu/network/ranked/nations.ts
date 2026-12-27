import {
  type MenuSettings,
  patchStoredSettings,
  readStoredSettings,
} from '@open-northland/client-shell/settings/store';
import { messages, tribeName } from '@open-northland/i18n';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import { node } from '../../dom.js';
import { switchRow } from '../../lobby-controls/switch-row.js';
import { ownChoice } from './own-choice.js';

/** The nations the player last chose, in this room or another. */
type KeptNations = Pick<MenuSettings, 'rankedNation' | 'rankedNationDraw' | 'rankedNations'>;

/** What of `kept` the relay is asked for: the one nation or those to draw from, as far as `pool` has them.
 *  Without any that is the first nation, and all of them for a draw. */
function wantedNations(
  { rankedNation, rankedNationDraw, rankedNations }: KeptNations,
  pool: readonly number[],
): readonly number[] {
  const wanted = pool.filter((nation) =>
    rankedNationDraw ? rankedNations.includes(nation) : nation === rankedNation,
  );
  if (wanted.length > 0) return wanted;
  return rankedNationDraw ? pool : pool.slice(0, 1);
}

export interface NationCardView {
  readonly pool: readonly number[];
  readonly chosen: readonly number[];
  /** The room is past the choice. */
  readonly settled: boolean;
  /** The one drawn from `chosen`, once the start revealed it. */
  readonly drawn: number | null;
  readonly connected: boolean;
}

const nationsKey = (nations: readonly number[]): string => nations.join();
const RADIO_GROUP = 'ranked-nation';

/** The player's nation: one of the tiles, or with the switch on several for the match to draw from. `change`
 *  sends the relay the nations it may draw from, one for a player who chose it. */
export function nationCard(change: (nations: readonly number[]) => void) {
  const copy = messages().networkRanked.nations;
  const root = node('section', 'network-room__card network-nations');
  const list = node('div', 'network-nations__list');
  list.setAttribute('aria-label', copy.title);
  const several = switchRow(copy.draw, () => keep({ rankedNationDraw: !drawing }));
  several.label.addEventListener('click', () => several.pill.click());
  const head = node('header', 'network-nations__head');
  head.append(node('h3', '', copy.title), several.row);
  root.append(head, list);
  const inputs = new Map<number, HTMLInputElement>();
  const own = ownChoice(nationsKey);
  let kept: KeptNations = readStoredSettings();
  let last: NationCardView | null = null;
  /** As shown: the relay's or the player's own of a moment ago. */
  let chosen: readonly number[] = [];
  let drawing = false;

  function pick(nation: number): void {
    if (last === null) return;
    if (!drawing) {
      keep({ rankedNation: nation });
      return;
    }
    const marked = last.pool.filter((each) => (each === nation) !== chosen.includes(each));
    if (marked.length > 0) keep({ rankedNationDraw: true, rankedNations: marked });
    // One always stays, and the click has just cleared it.
    else paint();
  }
  function keep(next: Partial<KeptNations>): void {
    patchStoredSettings(next);
    kept = { ...kept, ...next };
    ask(chosen);
  }
  /** Asks for what the player last chose, unless the relay was already told so with `before`. */
  function ask(before: readonly number[]): void {
    if (last === null) return;
    const wanted = wantedNations(kept, last.pool);
    own.make(wanted);
    if (nationsKey(wanted) !== nationsKey(before)) change(wanted);
    paint();
  }
  function lay(pool: readonly number[]): void {
    if (nationsKey(pool) === nationsKey([...inputs.keys()])) return;
    inputs.clear();
    list.replaceChildren(
      ...pool.map((nation) => {
        const input = node('input');
        input.name = RADIO_GROUP;
        input.addEventListener('change', () => pick(nation));
        inputs.set(nation, input);
        const tile = node('label', 'network-choice network-nations__nation');
        tile.append(
          input,
          tribeEmblem(nation, 'network-nations__emblem'),
          node('span', '', tribeName(nation)),
        );
        return tile;
      }),
    );
  }
  function paint(): void {
    if (last === null) return;
    const { pool, settled, drawn, connected } = last;
    lay(pool);
    chosen = own.over(last.chosen);
    drawing = drawn === null && (kept.rankedNationDraw || chosen.length > 1);
    const held = settled || !connected;
    list.setAttribute('role', drawing ? 'group' : 'radiogroup');
    for (const [nation, input] of inputs) {
      // The type comes last: a ticked box that turns into a radio button clears the others.
      input.checked = drawn === null ? chosen.includes(nation) : nation === drawn;
      input.type = drawing ? 'checkbox' : 'radio';
      input.disabled = held;
    }
    several.paint(drawing, held);
    several.row.hidden = settled;
  }
  return {
    root,
    update(view: NationCardView): void {
      const before = last;
      last = view;
      own.seen(view.chosen, !view.settled);
      paint();
      if (view.settled || !view.connected) return;
      // The relay gives a newcomer the whole pool, and so a player whose nations have all left it.
      if (before?.connected !== true || nationsKey(before.pool) !== nationsKey(view.pool)) ask(view.chosen);
    },
    refused(): void {
      own.refused();
      paint();
    },
  };
}
