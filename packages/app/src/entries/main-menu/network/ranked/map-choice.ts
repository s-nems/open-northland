import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { type RankedMapChoice, UNDRAWN_MAP_ID } from '@open-northland/net-protocol';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';

/** How a ranked room gets its map: by veto, or one of the pool picked by the room's creator. */
export function mapChoiceControl(
  title: (mapId: string) => string,
  change: (choice: RankedMapChoice) => void,
) {
  const dropdown = dropdownControl<string>({
    label: messages().networkRoom.map,
    className: 'main-menu__dropdown',
    entries: [],
    active: UNDRAWN_MAP_ID,
    onPick: (id) => change(id === UNDRAWN_MAP_ID ? { kind: 'veto' } : { kind: 'map', mapId: id }),
  });
  let listed = '';
  return {
    root: dropdown.root,
    button: dropdown.button,
    update(pool: readonly string[], choice: RankedMapChoice, disabled: boolean): void {
      const entries: readonly DropdownChoice<string>[] = [
        { id: UNDRAWN_MAP_ID, label: messages().networkRanked.mapVeto },
        ...pool.map((mapId) => ({ id: mapId, label: title(mapId) })),
      ];
      // Laid again only for other maps or names, since that closes the open list.
      const key = JSON.stringify(entries);
      if (key !== listed) dropdown.setEntries(entries);
      listed = key;
      dropdown.setActive(choice.kind === 'veto' ? UNDRAWN_MAP_ID : choice.mapId);
      dropdown.setDisabled(disabled);
    },
  };
}

type Plural = Readonly<Record<'one' | 'few' | 'many', string>>;

/** A sentence about `count` maps. */
export function aboutMaps(forms: Plural, count: number): string {
  return formatMessage(pluralForm(count, forms, bcp47Tag()), { count });
}
