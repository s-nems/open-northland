import type { LandscapeKind } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { meanColour, sampleKinds } from '../../../../../src/editor/stages/objects/tint/samples.js';

const kind = (name: string, highest: number): LandscapeKind => ({
  name,
  section: 'plants',
  part: 'trees',
  ground: { anywhere: true, land: true, water: true },
  ownable: false,
  grows: false,
  chest: false,
  highest,
  states: highest,
});

describe('the samples of „Barwa” on objects', () => {
  it('offers the landscape kinds the content knows, the commonest first, each at its highest level', () => {
    const kinds = new Map([
      ['stone', kind('stone', 1)],
      ['tree', kind('tree', 4)],
    ]);
    const census = [
      { kind: { thing: 'landscape', name: 'stone' }, count: 1 },
      { kind: { thing: 'herd', species: 'deer' }, count: 9 },
      { kind: { thing: 'landscape', name: 'unknown' }, count: 7 },
      { kind: { thing: 'landscape', name: 'tree' }, count: 2 },
    ] as const;
    expect(sampleKinds(census, kinds)).toEqual([
      { name: 'tree', level: 4 },
      { name: 'stone', level: 1 },
    ]);
  });

  it('takes a picture’s colour from the pixels at least half seen', () => {
    const pixels = Uint8ClampedArray.of(200, 100, 0, 255, 100, 50, 0, 255, 255, 255, 255, 10);
    expect(meanColour(pixels)).toBe(0x964b00);
    expect(meanColour(Uint8ClampedArray.of(255, 255, 255, 0))).toBeNull();
  });
});
