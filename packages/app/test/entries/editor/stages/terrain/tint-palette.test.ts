import { describe, expect, it } from 'vitest';
import { tintEffect } from '../../../../../src/entries/editor/stages/terrain/tint-palette.js';

describe('what a tint does', () => {
  it('groups a colour by its hue where it has one, else by its lightness', () => {
    const of = (colour: number) => {
      const { group, light, hue } = tintEffect(colour);
      return [group, light, hue];
    };
    expect(of(0x404040)).toEqual(['darker', 'darker', null]);
    expect(of(0xa0a0a0)).toEqual(['brighter', 'brighter', null]);
    expect(of(0xc08040)).toEqual(['warmer', 'same', 'orange']);
    expect(of(0x6070a0)).toEqual(['cooler', 'darker', 'blue']);
    expect(of(0x60a060)).toEqual(['other', 'darker', 'green']);
    expect(of(0x828080)).toEqual(['other', 'same', null]);
  });
});
