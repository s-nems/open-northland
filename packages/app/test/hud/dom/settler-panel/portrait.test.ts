// @vitest-environment jsdom

import { messages } from '@open-northland/i18n';
import { TIP_ATTRIBUTE } from '@open-northland/ui/parts/dom';
import { expect, it, vi } from 'vitest';
import type { SettlerPanelDeps } from '../../../../src/hud/dom/settler-panel/actions.js';
import { createPortraitSection } from '../../../../src/hud/dom/settler-panel/portrait.js';
import { warmModel } from '../../../../src/hud/dom/settler-panel/warm-model.js';

const PERSON = 7;

it('shows whether the view follows the person each frame, and offers nobody of another seat', () => {
  let followed: number | null = null;
  const toggleFollow = vi.fn();
  const section = createPortraitSection(
    { actions: { toggleFollow }, followed: () => followed, icons: vi.fn() } as unknown as SettlerPanelDeps,
    () => PERSON,
  );
  const copy = messages().hud.settlerPanel;
  const model = { ...warmModel([]), foreign: false };
  section.update(model);
  const follow = section.element.querySelector<HTMLButtonElement>(`[aria-label="${copy.follow}"]`);
  if (follow === null) throw new Error('no follow button');

  follow.click();
  expect(toggleFollow).toHaveBeenCalledWith(PERSON);
  const shown = (): (string | null)[] => [
    follow.getAttribute('aria-pressed'),
    follow.getAttribute(TIP_ATTRIBUTE),
  ];
  expect(shown()).toEqual(['false', copy.followHint]);
  followed = PERSON;
  section.refresh();
  expect(shown()).toEqual(['true', copy.unfollow]);
  followed = PERSON + 1;
  section.refresh();
  expect(shown()).toEqual(['false', copy.followHint]);

  section.update({ ...model, foreign: true });
  expect(follow.hidden).toBe(true);
});
