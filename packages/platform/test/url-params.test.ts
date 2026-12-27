import { expect, it } from 'vitest';
import { menuSearch } from '../src/url-params.js';

it('carries the player settings to the menu, and no world, seat, way back to the editor or diagnostic pin', () => {
  const current = new URLSearchParams(
    'map=twierdza&subMap=s2&player=0&seed=4&lang=pol&editorReturn=twierdza%3Arules&uiscale=2&speed=3',
  );
  expect(menuSearch(current)).toBe('?lang=pol&speed=3');
});
