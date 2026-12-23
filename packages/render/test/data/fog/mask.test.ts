import { FOG_STATE } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { fogOpenAtNode, fogTileVisible } from '../../../src/data/fog/index.js';
import { fogViewOf } from '../../support/fixtures.js';

it('answers a node by the cell it halves to, on straight and staggered rows', () => {
  const view = fogViewOf(new Map([['2,3', FOG_STATE.VISIBLE]]), 1);
  const open: string[] = [];
  for (let hy = 4; hy <= 9; hy++)
    for (let hx = 2; hx <= 7; hx++)
      if (fogOpenAtNode((x, y) => fogTileVisible(view, x, y), hx, hy)) open.push(`${hx},${hy}`);
  expect(open).toEqual(['4,6', '5,6', '4,7', '5,7']);
});
