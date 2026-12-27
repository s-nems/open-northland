import { messages } from '@open-northland/i18n';
import type { PlayerFlag } from '@open-northland/net-protocol';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { flagCodes, flagName, flagUrl } from './catalog.js';
import { ownFlag } from './own.js';

/** The dropdown's id for no flag; flag codes are two capital letters. */
const NONE = 'none';
/** What the narrow button shows for no flag, where a flag would be. */
const NO_FLAG_FACE = '-';

/** The field that chooses the player's flag. */
export function flagPicker() {
  const copy = messages().network;
  let value = ownFlag();
  const choices: DropdownChoice<string>[] = [
    { id: NONE, label: copy.noFlag, short: NO_FLAG_FACE },
    ...flagCodes().flatMap((code) => {
      const image = flagUrl(code);
      return image === undefined ? [] : [{ id: code, label: flagName(code), image }];
    }),
  ];
  const dropdown = dropdownControl({
    label: copy.flag,
    className: 'main-menu__dropdown',
    entries: choices,
    active: value ?? NONE,
    onPick: (id) => {
      value = id === NONE ? undefined : id;
      dropdown.setActive(id);
      describe();
    },
  });
  // The button shows the flag alone; its name is the tooltip.
  const describe = (): void => {
    dropdown.button.title = value === undefined ? copy.noFlag : flagName(value);
  };
  describe();
  dropdown.root.classList.add('network-menu__flag');
  return {
    element: dropdown.root,
    value: (): PlayerFlag | undefined => value,
    setDisabled: dropdown.setDisabled,
  };
}
