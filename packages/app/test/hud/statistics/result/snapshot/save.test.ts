// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { snapshotFileName, withAlpha } from '../../../../../src/hud/statistics/result/snapshot/save.js';

describe('summary snapshot file', () => {
  it("names the file by the map and the client's local date and time, as any file system takes it", () => {
    const at = new Date(2026, 11, 18, 9, 5);
    expect(snapshotFileName('Nowa: Nadzieja?', at)).toBe('open-northland-Nowa-Nadzieja-2026-12-18-0905.png');
    expect(snapshotFileName(null, at)).toBe('open-northland-2026-12-18-0905.png');
  });

  it('tints a hex colour and leaves any other colour as it is', () => {
    expect(withAlpha('#c1baa8', 0.5)).toBe('#c1baa880');
    expect(withAlpha('rgb(1 2 3)', 0.5)).toBe('rgb(1 2 3)');
  });
});
