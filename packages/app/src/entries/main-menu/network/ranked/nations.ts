import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages, tribeName } from '@open-northland/i18n';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import { node } from '../../dom.js';
import { ownChoice } from './own-choice.js';

/** The nations of the player's last ranked game that `pool` still has, all of it for a first one. */
export function rememberedNations(pool: readonly number[]): readonly number[] {
  const kept = readStoredSettings().rankedNations.filter((nation) => pool.includes(nation));
  return kept.length > 0 ? kept : pool;
}

export function rememberNations(nations: readonly number[]): void {
  patchStoredSettings({ rankedNations: nations });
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

/** The nations a ranked match may draw the player's from, one button each. One always stays chosen. */
export function nationCard(change: (nations: readonly number[]) => void) {
  const copy = messages().networkRanked.nations;
  const root = node('section', 'network-room__card network-nations');
  const list = node('div', 'network-nations__list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', copy.title);
  const hint = node('p', 'network-room__muted');
  const head = node('header', 'network-nations__head');
  head.append(node('h3', '', copy.title), hint);
  root.append(head, list, node('p', 'network-room__muted', copy.secret));
  const buttons = new Map<number, HTMLButtonElement>();
  const own = ownChoice((nations: readonly number[]) => nations.join());
  let last: NationCardView | null = null;
  let chosen: readonly number[] = [];

  function toggle(nation: number): void {
    const next = [...buttons.keys()].filter((each) =>
      each === nation ? !chosen.includes(each) : chosen.includes(each),
    );
    if (next.length === 0) return;
    change(next);
    chose(next);
  }
  function chose(nations: readonly number[]): void {
    own.make(nations);
    paint();
  }
  function lay(pool: readonly number[]): void {
    if (pool.length === buttons.size && pool.every((nation) => buttons.has(nation))) return;
    buttons.clear();
    list.replaceChildren(
      ...pool.map((nation) => {
        const button = node('button', 'network-nations__nation');
        button.type = 'button';
        button.append(tribeEmblem(nation, 'network-nations__emblem'), node('span', '', tribeName(nation)));
        button.addEventListener('click', () => toggle(nation));
        buttons.set(nation, button);
        return button;
      }),
    );
  }
  function paint(): void {
    if (last === null) return;
    const { pool, settled, drawn, connected } = last;
    lay(pool);
    chosen = own.over(last.chosen);
    for (const [nation, button] of buttons) {
      const on = drawn === null ? chosen.includes(nation) : nation === drawn;
      button.setAttribute('aria-pressed', String(on));
      button.disabled = settled || !connected;
    }
    hint.textContent = chosen.length > 1 ? copy.several : settled ? '' : copy.one;
    root.classList.toggle('is-drawn', drawn !== null);
  }
  return {
    root,
    update(view: NationCardView): void {
      last = view;
      own.seen(view.chosen, !view.settled && view.connected);
      paint();
    },
    /** `nations` went to the relay without a click here. */
    chose,
    refused(): void {
      own.refused();
      paint();
    },
  };
}
