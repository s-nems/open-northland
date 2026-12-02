import { describe, expect, it } from 'vitest';
import { CampaignPair, MapId, SquareId, SUB_MAP_CAMPAIGN_ID, TextId } from '../../src/map-format/ids.js';
import { SubMapId } from '../../src/schema/maps/ids.js';

describe('identifiers', () => {
  it('reads a numbered id as its prefix and a number without leading zeros of at most 9 digits', () => {
    for (const id of ['t0', 't7', 't123456789']) expect(TextId.safeParse(id).success).toBe(true);
    for (const id of ['t01', 't1234567890', 't-1', 't1.5', 'tr1', 'T1', 't']) {
      expect(TextId.safeParse(id).success).toBe(false);
    }
    expect(SquareId.safeParse('sq3').success).toBe(true);
    expect(SubMapId.safeParse('sq3').success).toBe(false);
  });

  it('takes a folder slug or a lowercase UUID as a map id', () => {
    for (const id of ['magiczny_las', 'wonder-campaign_03_08', '0f8c2a6e-4b1d-4c3e-9a7f-2d5e6b8c1a90']) {
      expect(MapId.safeParse(id).success).toBe(true);
    }
    for (const id of ['', 'Magiczny_las', 'las.map', 'a'.repeat(129)]) {
      expect(MapId.safeParse(id).success).toBe(false);
    }
  });

  it('leaves the sub-map campaign number to lowering: no authored pair names it', () => {
    expect(CampaignPair.safeParse({ campaign: SUB_MAP_CAMPAIGN_ID - 1, mission: 1 }).success).toBe(true);
    expect(CampaignPair.safeParse({ campaign: SUB_MAP_CAMPAIGN_ID, mission: 1 }).success).toBe(false);
  });
});
