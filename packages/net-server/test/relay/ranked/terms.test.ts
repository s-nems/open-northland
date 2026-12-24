import { FOG_MODE } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { RANKED_FOG } from '../../../src/relay/ranked/terms.js';

it('ranked games play the classic map with fog of war', () => {
  expect(RANKED_FOG).toBe(FOG_MODE.CLASSIC_FOG_OF_WAR);
});
