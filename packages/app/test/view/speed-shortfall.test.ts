import { formatMessage, messages } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { shortfallLook } from '../../src/view/speed-shortfall.js';

describe('local speed shortfall on the speed bar', () => {
  it('presses the preset the game reaches and names both speeds to the tenth', () => {
    expect(shortfallLook(null, 3)).toBeNull();
    expect(shortfallLook(1.43, 3)).toEqual({
      kind: 'slowed',
      title: formatMessage(messages().hud.speedShortfall, { delivered: '×1,4', requested: '×3' }),
      pressed: 'normal',
    });
    expect(shortfallLook(2.2, 3)).toMatchObject({ pressed: 'fast' });
  });
});
