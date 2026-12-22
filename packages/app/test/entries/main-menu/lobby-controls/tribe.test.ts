// @vitest-environment jsdom

import { CIVILIZATION_TRIBES } from '@open-northland/data';
import { afterEach, expect, it } from 'vitest';
import { tribePicker } from '../../../../src/entries/main-menu/lobby-controls/tribe.js';

afterEach(() => document.body.replaceChildren());

it('gives Esc back once a list removed while open is gone', () => {
  const picker = tribePicker(CIVILIZATION_TRIBES[0] ?? 0, () => undefined);
  document.body.append(picker.root);
  const list = picker.root.querySelector<HTMLElement>('[role="listbox"]');
  if (list === null) throw new Error('no list');
  // jsdom has no popovers: the browser's own toggle event, then its silent hide of a removed list.
  list.hidePopover = () => undefined;
  list.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'open' }));
  const taken = (): boolean =>
    !document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  expect(taken()).toBe(true);

  picker.root.remove();
  expect(taken()).toBe(false);
});
