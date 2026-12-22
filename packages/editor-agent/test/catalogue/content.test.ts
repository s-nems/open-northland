import { describe, expect, it } from 'vitest';
import { CONTENT_NAMES } from '../../../editor/test/fixtures/map.js';
import { contentEntries } from '../../src/catalogue/content.js';
import type { Production } from '../../src/ports/index.js';

const MILL: Production = {
  recipes: [{ makes: [{ good: 'flour', amount: 1 }], needs: [{ good: 'wheat', amount: 2 }] }],
  jobs: ['miller', 'carrier'],
};

describe('the content entries', () => {
  it("prints what a building type makes and who works it, and finds it by the good's name", () => {
    const names = {
      ...CONTENT_NAMES,
      buildings: ['work_mill_00', 'work_well_00'],
      goods: ['flour', 'wheat'],
    };
    const entries = contentEntries(names, {
      displayName: (kind, slug) => (kind === 'good' && slug === 'flour' ? 'Flour' : undefined),
      production: (houseType) => (houseType === 'work_mill_00' ? MILL : undefined),
    });
    const mill = entries.find((entry) => entry.name === 'work_mill_00');
    expect(mill?.sentence).toBe('makes flour from 2 wheat; worked by miller, carrier');
    expect(mill?.terms).toEqual(['flour', 'Flour']);
    expect(entries.find((entry) => entry.name === 'work_well_00')?.sentence).toBe('');
    expect(entries.find((entry) => entry.section === 'good' && entry.name === 'flour')?.sentence).toBe(
      'Flour, made in work_mill_00',
    );
  });
});
