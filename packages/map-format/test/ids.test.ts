import {
  KEEP_GROUP_NUMBER,
  MAP_AI_CONDITION_SLOTS,
  MISSION_TRIBUTE_SLOTS,
  SubMapId,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  CampaignPair,
  ConditionId,
  ConditionRef,
  GroupId,
  isEditorMapId,
  MapId,
  SignalId,
  SquareId,
  SUB_MAP_CAMPAIGN_ID,
  TextId,
  TributeId,
} from '../src/ids.js';
import { ScriptDocument } from '../src/script/document.js';
import { script } from './validate/fixture.js';

describe('identifiers', () => {
  it('reads a numbered id as its prefix and a number without leading zeros of at most 9 digits', () => {
    for (const id of ['t0', 't7', 't123456789']) expect(TextId.safeParse(id).success).toBe(true);
    for (const id of ['t01', 't1234567890', 't-1', 't1.5', 'tr1', 'T1', 't']) {
      expect(TextId.safeParse(id).success).toBe(false);
    }
    expect(SquareId.safeParse('sq3').success).toBe(true);
    expect(SubMapId.safeParse('sq3').success).toBe(false);
  });

  it('numbers a group by a prefix per kind, never 0 and never the number of keep', () => {
    for (const id of ['gp1', 'gv7', 'go123456789', 'ga4']) expect(GroupId.safeParse(id).success).toBe(true);
    for (const id of ['g1', 'gp0', 'go0', 'ga0', 'gv1234567890'])
      expect(GroupId.safeParse(id).success).toBe(false);
    for (const prefix of ['gp', 'gv', 'go', 'ga'])
      expect(GroupId.safeParse(`${prefix}${KEEP_GROUP_NUMBER}`).success).toBe(false);
    const groups = (...rows: object[]) => ScriptDocument.safeParse(script({ groups: rows })).success;
    expect(groups({ id: 'go5', kind: 'buildings' }, { id: 'ga5', kind: 'animals' })).toBe(true);
    expect(groups({ id: 'go5', kind: 'animals' })).toBe(false);
    expect(groups({ id: 'gp5', kind: 'vehicles' })).toBe(false);
    expect(groups({ id: 'gv5', kind: 'animals' })).toBe(false);
  });

  it('numbers a computer condition and a signal by a condition slot and a tribute by a tribute slot', () => {
    const bounded = [
      { id: ConditionId, prefix: 'c', slots: MAP_AI_CONDITION_SLOTS },
      { id: SignalId, prefix: 'sg', slots: MAP_AI_CONDITION_SLOTS },
      { id: TributeId, prefix: 'tr', slots: MISSION_TRIBUTE_SLOTS },
    ];
    for (const { id, prefix, slots } of bounded) {
      const held = Array.from({ length: slots + 2 }, (_, n) => id.safeParse(`${prefix}${n}`).success);
      expect(held).toEqual([...new Array<boolean>(slots).fill(true), false, false]);
      expect(id.safeParse(`${prefix}01`).success).toBe(false);
    }
    expect(['c7', 'sg7', 'c100', 'sg100', 'tr7'].map((ref) => ConditionRef.safeParse(ref).success)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('takes a folder slug or a lowercase UUID as a map id', () => {
    for (const id of ['magiczny_las', 'wonder-campaign_03_08', '0f8c2a6e-4b1d-4c3e-9a7f-2d5e6b8c1a90']) {
      expect(MapId.safeParse(id).success).toBe(true);
    }
    for (const id of ['', 'Magiczny_las', 'las.map', 'a'.repeat(129)]) {
      expect(MapId.safeParse(id).success).toBe(false);
    }
  });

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

  it('leaves the sub-map campaign number to lowering: no authored pair names it', () => {
    expect(CampaignPair.safeParse({ campaign: SUB_MAP_CAMPAIGN_ID - 1, mission: 1 }).success).toBe(true);
    expect(CampaignPair.safeParse({ campaign: SUB_MAP_CAMPAIGN_ID, mission: 1 }).success).toBe(false);
  });
});
