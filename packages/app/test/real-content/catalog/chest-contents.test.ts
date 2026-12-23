import { systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hasRealIr, loadContentUnderTest } from '../helpers.js';

const { CHEST_CONTENTS, resolveChestReward } = systems;

/**
 * Pin the chest-contents table against the real extracted content. The sim opens a chest empty when a
 * reward's slug is unknown, so a typo turns a treasure into nothing with no symptom - every slug the
 * table names must resolve.
 */
describe.runIf(hasRealIr())('chest contents against real content', () => {
  it('every reward slug and animal tribe resolves, so no known chest type opens empty', async () => {
    const { merge } = await loadContentUnderTest();
    const content = merge.content;
    for (const [type, reward] of CHEST_CONTENTS) {
      // The catapult chest is a named gap; an empty chest's rule pays.
      if (reward.kind === 'vehicle' || reward.kind === 'nothing') continue;
      for (const kind of ['wooden', 'magical'] as const) {
        expect(resolveChestReward(content, kind, type).kind, `chest type ${type} (${kind})`).not.toBe(
          'nothing',
        );
      }
    }
  });
});
