import { messages } from '@open-northland/i18n';
import { expect, it } from 'vitest';
import { VIKING_BUILDINGS } from '../../src/catalog/buildings.js';

it('has a Polish name for every catalog building', () => {
  const names: Readonly<Record<string, string | undefined>> = messages('pol').building;
  expect(VIKING_BUILDINGS.filter(({ id }) => names[id] === undefined).map(({ id }) => id)).toEqual([]);
});
