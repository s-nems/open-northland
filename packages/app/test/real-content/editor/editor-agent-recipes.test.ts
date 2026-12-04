import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { type AgentHost, openAgentHost } from './agent-host.js';

/**
 * apply_edits running the editor's recipes on a campaign map: an objective with a reward and attack
 * waves land as one undo step each, on nodes find_spots gives, and the check finds nothing new that
 * blocks play.
 */
const MAP = 'kraina_tysisca_jezior_1_1';
const PLAYER = 0;
const ATTACKER = 1;
const SOLDIER_JOB = 'soldier_spear_wooden';
const GOOD = 'wood';
const SPOTS = 2;

/** The count of problems that block play, off get_problems' summary line. */
async function blocking(host: AgentHost): Promise<number> {
  const reply = await host.call('get_problems', {});
  const count = /(\d+) blocks? play/.exec(reply.text)?.[1];
  if (count === undefined) throw new Error(`get_problems gave no count:\n${reply.text}`);
  return Number(count);
}

/** Nodes near seat `seat`'s start where a point fits, as find_spots lists them. */
async function spotsNear(host: AgentHost, seat: number): Promise<string[]> {
  const reply = await host.call('find_spots', { for: 'point', near: { seat }, count: SPOTS });
  return [...reply.text.matchAll(/^\d+\. (\d+,\d+)/gm)].map((match) => match[1] ?? '');
}

describe.runIf(hasRealIr())('apply_edits running recipes on a campaign map', () => {
  it(`writes an objective and attack waves on ${MAP}, each one undo step, with no new blocking problem`, async () => {
    const host = await openAgentHost(MAP);
    try {
      const before = await blocking(host);
      const [camp, gate] = await spotsNear(host, PLAYER);
      const [raid] = await spotsNear(host, ATTACKER);
      expect([camp, gate, raid].every((node) => node !== undefined && node !== '')).toBe(true);
      const objective = await host.call('apply_edits', {
        note: 'Wood for the camp',
        ops: [
          {
            op: 'recipe',
            recipe: 'objective',
            params: {
              player: PLAYER,
              text: { eng: 'Bring wood to the camp', pol: 'Przynieś drewno do obozu' },
              ask: { kind: 'goods', good: GOOD, amount: 20, area: { node: camp, range: 3, label: 'Camp' } },
              reward: { kind: 'units', job: 'carrier', amount: 2, point: { node: gate, label: 'Gate' } },
            },
          },
        ],
      });
      expect(objective.isError, objective.text).toBe(false);
      expect(host.history.nextUndo?.name.params).toMatchObject({ note: 'Wood for the camp' });

      const waves = await host.call('apply_edits', {
        note: 'Raids',
        ops: [
          {
            op: 'recipe',
            recipe: 'attackWaves',
            params: {
              attacker: ATTACKER,
              troops: [{ job: SOLDIER_JOB, amount: 4 }],
              spawn: { node: raid, label: 'Raid camp' },
              target: { node: camp, label: 'Raid target' },
              first: 1200,
              pace: 'time',
              interval: 900,
              waves: 3,
            },
          },
        ],
      });
      expect(waves.isError, waves.text).toBe(false);
      expect(waves.text).toMatch(/\$recipe0_rule3=r\d+/);
      expect(await blocking(host)).toBeLessThanOrEqual(before);
    } finally {
      host.dispose();
    }
  });
});
