// @vitest-environment jsdom

import type { CampaignDocument } from '@open-northland/map-format';
import { afterEach, expect, it, vi } from 'vitest';
import { createPictureMap } from '../../src/campaigns/picture-map.js';
import { loadEditorMessages } from '../../src/i18n/index.js';

type Missions = CampaignDocument['missions'];

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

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

it('finishes a drag though the campaign is drawn anew under it, and heeds one pointer at a time', async () => {
  const captured = new Set<number>();
  const pointer = (on: HTMLElement, type: string, pointerId: number, clientX = 0): void => {
    on.dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY: 0, button: 0, bubbles: true }));
  };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 1000,
    height: 1000,
  } as DOMRect);
  Object.assign(HTMLElement.prototype, {
    setPointerCapture: (id: number) => captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
  });
  const missions: Missions = [
    { map: 'a', x: 2000, y: 5000 },
    { map: 'b', x: 8000, y: 5000 },
  ];
  const routed = vi.fn();
  const picture = createPictureMap((await loadEditorMessages('eng')).campaigns, { moved: vi.fn(), routed });
  document.body.append(picture.element);
  const draw = (): void => picture.missions(missions, ({ map }) => map);
  draw();
  const bend = document.querySelector<HTMLElement>('.editor-campaigns__bend');
  if (bend === null) throw new Error('no bend');
  pointer(bend, 'pointerdown', 1);
  pointer(bend, 'pointermove', 1, 400);
  draw();
  expect(bend.isConnected).toBe(true);
  pointer(bend, 'pointerdown', 2);
  pointer(bend, 'lostpointercapture', 2);
  pointer(bend, 'pointermove', 1, 600);
  pointer(bend, 'lostpointercapture', 1);
  expect(routed.mock.calls).toEqual([['b', [{ x: 0.6, y: 0 }]]]);
  expect(picture.element.classList.contains('is-dragging')).toBe(false);
  // A press that moved nothing lets the waiting picture through.
  draw();
  const again = document.querySelector<HTMLElement>('.editor-campaigns__bend');
  if (again === null) throw new Error('no bend');
  pointer(again, 'pointerdown', 3);
  draw();
  pointer(again, 'lostpointercapture', 3);
  expect(again.isConnected).toBe(false);
});
