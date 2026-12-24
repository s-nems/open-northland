import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { type RankedMapChoice, UNDRAWN_MAP_ID } from '@open-northland/net-protocol';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { node } from '../../dom.js';

/** How a ranked room gets its map: drawn after vetoes, or one of the pool picked by the room's creator. */
export function mapChoiceControl(
  title: (mapId: string) => string,
  change: (choice: RankedMapChoice) => void,
) {
  const copy = messages().networkRanked;
  const dropdown = dropdownControl<string>({
    label: copy.create.map,
    className: 'main-menu__dropdown',
    entries: [],
    active: UNDRAWN_MAP_ID,
    onPick: (id) => change(id === UNDRAWN_MAP_ID ? { kind: 'random' } : { kind: 'map', mapId: id }),
  });
  let listed = '';
  return {
    root: dropdown.root,
    button: dropdown.button,
    update(pool: readonly string[], choice: RankedMapChoice, disabled: boolean): void {
      const entries: readonly DropdownChoice<string>[] = [
        { id: UNDRAWN_MAP_ID, label: copy.randomMap },
        ...pool.map((mapId) => ({ id: mapId, label: title(mapId) })),
      ];
      // Laid again only for other maps or names, since that closes the open list.
      const key = JSON.stringify(entries);
      if (key !== listed) dropdown.setEntries(entries);
      listed = key;
      dropdown.setActive(choice.kind === 'random' ? UNDRAWN_MAP_ID : choice.mapId);
      dropdown.setDisabled(disabled);
    },
  };
}

type Plural = Readonly<Record<'one' | 'few' | 'many', string>>;

/** A sentence about `count` maps. */
export function aboutMaps(forms: Plural, count: number): string {
  return formatMessage(pluralForm(count, forms, bcp47Tag()), { count });
}

/** A field with a caption that is no `<label>`, for a control made of buttons. */
export function captioned(caption: string, control: HTMLElement, className = ''): HTMLElement {
  const root = node('div', `network-menu__field ${className}`.trimEnd());
  root.append(node('span', '', caption), control);
  return root;
}
