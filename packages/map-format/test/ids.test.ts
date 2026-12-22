import { describe, expect, it } from 'vitest';
import { isEditorMapId } from '../src/ids.js';

describe('identifiers', () => {
  it("tells an editor map's lowercase UUID v4 from a slug, a catalogue id and other UUIDs", () => {
    expect(isEditorMapId(crypto.randomUUID())).toBe(true);
    for (const id of [
      'magiczny_las',
      '12-magiczny_las',
      '0f8c2a6e-4b1d-1c3e-9a7f-2d5e6b8c1a90',
      '0F8C2A6E-4B1D-4C3E-9A7F-2D5E6B8C1A90',
      '0f8c2a6e-4b1d-4c3e-9a7f-2d5e6b8c1a90-map',
    ]) {
      expect(isEditorMapId(id)).toBe(false);
    }
  });
});
