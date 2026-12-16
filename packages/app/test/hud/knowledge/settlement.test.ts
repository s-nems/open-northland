import type { ContentSet } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import type { UnlockKind, UnlockStatus } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import { GOOD, HOUSE, knowledgeContent, VIKING } from '../../../../content/test/support/knowledge-content.js';
import { createKnowledgeSettlement, knowledgeStatusOf } from '../../../src/hud/knowledge/settlement.js';

const OPEN: UnlockStatus = {
  allowed: true,
  enabled: true,
  enablingJobs: [],
  requiredJobs: [],
  requiredGoods: [],
};
const BANNED: UnlockStatus = { ...OPEN, allowed: false, enabled: false };
const LOCKED: UnlockStatus = {
  ...OPEN,
  enabled: false,
  requiredGoods: [{ good: GOOD.iron, jobs: [] }],
};

const content: ContentSet = knowledgeContent();
const SEAT = 2;

describe('the settlement Knowledge reads', () => {
  it('tells a map ban from a discovery still to make', () => {
    expect(knowledgeStatusOf(content, OPEN).kind).toBe('available');
    expect(knowledgeStatusOf(content, BANNED).kind).toBe('mapForbidden');
    expect(knowledgeStatusOf(content, LOCKED)).toEqual({
      kind: 'locked',
      missing: [messages().goods.iron],
    });
  });

  it('reads each status for its seat and tribe, once per refresh, and never asks in between', async () => {
    const unlockStatus = vi.fn(
      (kind: UnlockKind, typeId: number): Promise<UnlockStatus> =>
        Promise.resolve(kind === 'house' && typeId === HOUSE.druid ? BANNED : OPEN),
    );
    const settlement = createKnowledgeSettlement({
      content,
      tribe: VIKING,
      seat: () => SEAT,
      tribeOf: () => VIKING,
      unlockStatus,
      progressOf: () => () => null,
    });
    await settlement.refresh();
    const asked = unlockStatus.mock.calls.length;
    expect(unlockStatus).toHaveBeenCalledWith('house', HOUSE.druid, VIKING, SEAT);
    expect(settlement.status('building', HOUSE.druid).kind).toBe('mapForbidden');
    expect(settlement.status('job', 1).kind).toBe('available');
    expect(unlockStatus).toHaveBeenCalledTimes(asked);
  });

  it('reads a watched seat by its own people, and says which people it read', async () => {
    const OTHER_TRIBE = VIKING + 1;
    const unlockStatus = vi.fn(() => Promise.resolve(OPEN));
    const progressOf = vi.fn(() => () => null);
    const settlement = createKnowledgeSettlement({
      content,
      tribe: VIKING,
      seat: () => SEAT,
      tribeOf: () => OTHER_TRIBE,
      unlockStatus,
      progressOf,
    });
    expect(settlement.tribe).toBe(VIKING);
    await settlement.refresh();
    expect(settlement.tribe).toBe(OTHER_TRIBE);
    expect(unlockStatus).toHaveBeenCalledWith('house', HOUSE.druid, OTHER_TRIBE, SEAT);
    expect(progressOf).toHaveBeenCalledWith(SEAT, OTHER_TRIBE);
  });

  it('a watcher with no seat reads everything open', async () => {
    const unlockStatus = vi.fn(() => Promise.resolve(BANNED));
    const settlement = createKnowledgeSettlement({
      content,
      tribe: VIKING,
      seat: () => null,
      tribeOf: () => VIKING,
      unlockStatus,
      progressOf: () => () => null,
    });
    await settlement.refresh();
    expect(unlockStatus).not.toHaveBeenCalled();
    expect(settlement.status('building', HOUSE.druid).kind).toBe('available');
  });
});
