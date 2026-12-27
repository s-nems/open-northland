import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rampPalette } from '../../../../../packages/formats/test/fixtures/palette.js';
import { encodePcx } from '../../../../../packages/formats/test/fixtures/pcx.js';
import { loadVertexPalette } from '../../../src/stages/ir/vertex-palette.js';
import { type GameOutTemp, makeGameOutTemp } from '../../support/game-tree.js';

describe('loadVertexPalette', () => {
  let temp: GameOutTemp;

  beforeEach(async () => {
    temp = await makeGameOutTemp('vertex-palette');
  });

  afterEach(() => temp.cleanup());

  it('reads the PCX colour table as 256 packed RGB entries, whatever the picture shows', async () => {
    await temp.write(
      'Data/Engine2D/bin/Palettes/misc/VertexColors.pcx',
      encodePcx({ width: 1, height: 1, pixels: Uint8Array.of(3), palette: rampPalette() }),
    );
    const colors = await loadVertexPalette({ data: temp.game });
    expect(colors).toHaveLength(256);
    expect(colors[1]).toBe(0x01fe07);
  });
});
