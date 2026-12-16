import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import type { MapOptionChoices } from '@open-northland/lockstep';
import { initialMapOptions } from '@open-northland/world/game/match/map-options';
import { node } from '../dom.js';
import { selectControl } from './select.js';

/**
 * The map's own options, a dropdown each under the author's titles, set apart from the settings every
 * map has; hidden for a map without any. `change` gets every choice of the map shown.
 */
export function mapOptionsPanel(change: (choices: MapOptionChoices) => void) {
  const panel = node('section', 'main-menu__mode-panel main-menu__map-options');
  panel.append(node('span', 'main-menu__mode-panel-title', messages().mainMenu.lobby.mapOptionsTitle));
  const rows = node('div', 'main-menu__map-options-rows');
  panel.append(rows);
  let options: MapSelectItem['options'] = [];
  let chosen: MapOptionChoices = {};
  let controls: readonly ReturnType<typeof selectControl>[] = [];

  const build = (): void => {
    controls = options.map(({ counter, title, choices }) =>
      selectControl(
        title,
        choices.map(({ value, label }) => ({ id: String(value), label })),
        (id) => {
          chosen = { ...chosen, [counter]: Number(id) };
          paint(false);
          change(chosen);
        },
        'main-menu__map-options-row',
      ),
    );
    rows.replaceChildren(...controls.map((control) => control.root));
  };
  const paint = (disabled: boolean): void => {
    for (const [at, { counter }] of options.entries())
      controls[at]?.update(String(chosen[counter]), disabled);
  };
  return {
    root: panel,
    /** Show the options of `item` as `choices` holds them, an option it leaves out at the author's. */
    update(
      item: Pick<MapSelectItem, 'options'> | null,
      choices: MapOptionChoices | undefined,
      disabled: boolean,
    ) {
      const next = item?.options ?? [];
      if (next !== options) {
        options = next;
        build();
      }
      chosen = initialMapOptions(options, choices) ?? {};
      panel.hidden = options.length === 0;
      paint(disabled);
    },
  };
}
