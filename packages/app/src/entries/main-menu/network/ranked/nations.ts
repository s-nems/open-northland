import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { messages, tribeName } from '@open-northland/i18n';
import { tribeEmblem } from '@open-northland/world-view/art/tribe-emblems';
import { node } from '../../dom.js';

/** The nations of the player's last ranked game that `pool` still has, all of it for a first one. */
export function rememberedNations(pool: readonly number[]): readonly number[] {
  const kept = readStoredSettings().rankedNations.filter((nation) => pool.includes(nation));
  return kept.length > 0 ? kept : pool;
}

export function rememberNations(nations: readonly number[]): void {
  patchStoredSettings({ rankedNations: nations });
}

/** The nations a ranked match may draw the player's from, one button each. One always stays chosen. */
export function nationPicker(caption: HTMLElement, change: (nations: readonly number[]) => void) {
  const { create } = messages().networkRanked;
  const root = node('div', 'network-nations');
  caption.textContent = create.nations;
  const list = node('div', 'network-nations__list');
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', create.nations);
  const hint = node('p', 'network-menu__muted');
  root.append(caption, list, hint);
  const buttons = new Map<number, HTMLButtonElement>();
  let chosen: readonly number[] = [];

  function toggle(nation: number): void {
    const next = [...buttons.keys()].filter((each) =>
      each === nation ? !chosen.includes(each) : chosen.includes(each),
    );
    if (next.length > 0) change(next);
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
  return {
    root,
    update(pool: readonly number[], nations: readonly number[], disabled: boolean): void {
      lay(pool);
      chosen = nations;
      for (const [nation, button] of buttons) {
        button.setAttribute('aria-pressed', String(nations.includes(nation)));
        button.disabled = disabled;
      }
      hint.textContent = nations.length > 1 ? create.manyNations : create.oneNation;
    },
  };
}
