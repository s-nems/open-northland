// @vitest-environment jsdom

import type { CampaignDocument } from '@open-northland/map-format';
import { afterEach, expect, it, vi } from 'vitest';
import { createPictureMap } from '../../src/campaigns/picture-map.js';
import { loadEditorMessages } from '../../src/i18n/index.js';

type Missions = CampaignDocument['missions'];

afterEach(() => document.body.replaceChildren());

it('puts the middle of a route into its way and takes a place of it out, the keyboard kept', async () => {
  let missions: Missions = [
    { map: 'a', x: 2000, y: 5000 },
    { map: 'b', x: 8000, y: 5000 },
  ];
  const routed = vi.fn((map: string, way: readonly { x: number; y: number }[]) => {
    const parts = way.map(({ x, y }) => ({ x: Math.round(x * 10_000), y: Math.round(y * 10_000) }));
    missions = missions.map(({ way: _way, ...mission }) =>
      mission.map === map && parts.length > 0 ? { ...mission, way: parts } : mission,
    );
    picture.missions(missions, ({ map: id }) => id);
  });
  const words = (await loadEditorMessages('eng')).campaigns;
  const picture = createPictureMap(words, { moved: vi.fn(), routed });
  document.body.append(picture.element);
  picture.missions(missions, ({ map }) => map);
  const dots = (label: string) => [
    ...document.querySelectorAll<HTMLElement>(`.editor-campaigns__bend[aria-label="${label}"]`),
  ];
  const key = (name: string): void => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
  };
  expect([dots(words.bendTip).length, dots(words.routeTip).length]).toEqual([1, 0]);
  dots(words.bendTip)[0]?.focus();
  key('ArrowLeft');
  key('ArrowLeft');
  expect(missions[1]?.way).toHaveLength(1);
  expect(missions[1]?.way?.[0]?.x).toBe(4900);
  expect([dots(words.bendTip).length, dots(words.routeTip).length]).toEqual([2, 1]);
  expect(document.activeElement).toBe(dots(words.routeTip)[0]);
  key('Delete');
  expect(missions[1]?.way).toBeUndefined();
  expect(document.activeElement?.textContent).toBe('2');
});
