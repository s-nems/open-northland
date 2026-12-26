// @vitest-environment jsdom
import { DEFAULT_MINIMAP_FRAME } from '@open-northland/client-shell/minimap/frames';
import { afterEach, expect, it } from 'vitest';
import { createMinimapChrome } from '../../../src/hud/minimap/chrome.js';

afterEach(() => document.body.replaceChildren());

const ignore = (): void => undefined;

it('shuts an open filter drawer once and hands the keyboard back to its button', () => {
  const plane = document.createElement('div');
  document.body.append(plane);
  const chrome = createMinimapChrome(
    plane,
    {
      onZoom: ignore,
      onReset: ignore,
      onSize: ignore,
      onLayer: ignore,
      onAllLayers: ignore,
      onScope: ignore,
      onGround: ignore,
      onMarkerSize: ignore,
      onColours: ignore,
    },
    DEFAULT_MINIMAP_FRAME,
    'overview',
  );
  const filters = chrome.root.querySelector<HTMLButtonElement>('.on-minimap-chrome__button--filters');
  filters?.click();
  expect(filters?.getAttribute('aria-expanded')).toBe('true');
  expect(chrome.closeFilters()).toBe(true);
  expect(filters?.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(filters);
  expect(chrome.closeFilters()).toBe(false);
  chrome.dispose();
});
