// @vitest-environment jsdom

import { mapItem } from '@open-northland/content/map-source/listing';
import type { MapOptionChoices } from '@open-northland/lockstep';
import { beforeEach, describe, expect, it } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import { mapOptionsPanel } from '../../../../src/entries/main-menu/lobby-controls/map-options.js';

const MAP = mapItem(
  {
    id: 'cave',
    name: { eng: 'Cave' },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    options: [
      {
        counter: 'ct1',
        initial: 0,
        title: { eng: 'Monsters' },
        choices: [
          { value: 0, title: { eng: 'Calm' } },
          { value: 2, title: { eng: 'Hard' } },
        ],
      },
    ],
  },
  'eng',
);

describe('mapOptionsPanel', () => {
  beforeEach(() => {
    const proto = HTMLElement.prototype as { showPopover?: () => void; hidePopover?: () => void };
    proto.showPopover = () => {};
    proto.hidePopover = () => {};
  });

  it("offers the map's options under the author's titles, and hides for a map without any", () => {
    const picked: MapOptionChoices[] = [];
    const panel = mapOptionsPanel((choices) => picked.push(choices));
    panel.update(MAP, undefined, false);
    expect(panel.root.hidden).toBe(false);
    expect(panel.root.textContent).toContain('Monsters');
    const button = panel.root.querySelector('button');
    expect(button?.textContent).toContain('Calm');
    button?.click();
    const hard = [...panel.root.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (option) => option.textContent === 'Hard',
    );
    hard?.click();
    expect(picked).toEqual([{ ct1: 2 }]);
    expect(button?.textContent).toContain('Hard');
    panel.update(MAP, { ct1: 2 }, true);
    expect(button?.textContent).toContain('Hard');
    panel.update({ options: [] }, undefined, false);
    expect(panel.root.hidden).toBe(true);
  });
});
