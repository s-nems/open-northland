// @vitest-environment jsdom

import type { CameraGestures } from '@open-northland/world-view/camera/camera-gestures';
import { afterEach, describe, expect, it } from 'vitest';
import { type ChoiceGroup, createChoiceWindow } from '../../../src/hud/dom/choice-window.js';

afterEach(() => {
  document.body.replaceChildren();
});

describe('the choice window', () => {
  const choices = (pictured: boolean): ChoiceGroup[] => [
    {
      label: 'Basic',
      rows: [
        { key: '6', label: 'Civilian' },
        { key: '8', label: 'Collector', ...(pictured ? { goodId: 'wood' } : {}) },
      ],
    },
  ];

  it('hands the camera its pan keys and the backdrop wheel and press, keeping the rest', () => {
    const handed: string[] = [];
    const camera: CameraGestures = {
      key: (event) => {
        handed.push(`key ${event.key}`);
        return event.key === 'ArrowLeft';
      },
      press: (event) => handed.push(`press ${(event.target as HTMLElement).className}`),
      wheel: (event) => handed.push(`wheel ${(event.target as HTMLElement).className}`),
    };
    const window = createChoiceWindow({
      title: 'Profession',
      camera,
      onPick: () => {},
      onDismiss: () => {},
    });
    window.update(choices(false));
    const row = document.querySelector('.on-choice-row');
    const dialog = document.querySelector('dialog');
    const plane = dialog?.firstElementChild;
    if (row === null || dialog === null || !(plane instanceof HTMLElement)) throw new Error('window missing');
    const reachedPage: string[] = [];
    document.addEventListener('keydown', (event) => reachedPage.push(event.key));

    for (const key of ['ArrowLeft', 'Escape', 'c'])
      row.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    expect(handed).toEqual(['key ArrowLeft', 'key Escape']); // 'c' went to the search field
    expect(document.querySelector<HTMLInputElement>('input[type=search]')?.value).toBe('c');
    expect(reachedPage).toEqual([]);

    handed.length = 0;
    const shownRow = document.querySelector('.on-choice-row');
    if (shownRow === null) throw new Error('search hid every row');
    for (const target of [shownRow, plane, dialog]) {
      target.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
      target.dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true }));
    }
    expect(handed).toEqual([
      'wheel on-hud',
      'press on-hud',
      'wheel on-choice-modal',
      'press on-choice-modal',
    ]);
  });
});
