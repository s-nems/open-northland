import { performance } from 'node:perf_hooks';
import { isDeepStrictEqual } from 'node:util';
import type { SubMapId } from '@open-northland/data';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import { ownGroups } from '@open-northland/editor/rules';
import { HARD_CAP_CHARS } from '@open-northland/editor-agent/budget';
import { foldRule, unfoldRule } from '@open-northland/editor-agent/script';
import { MAIN_SCOPE } from '@open-northland/editor-agent/session';
import { afterAll, describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { type AgentHost, openAgentHost } from './agent-host.js';

/**
 * The agent's tools over two converted maps of the content: a campaign mission with sub-maps and the
 * map with the largest script. Every read answers within the hard cap, a batch in a sub-map applies and
 * undoes, and every stored rule reads back exactly through the agent's fold. Each call's size and time
 * are printed, the cost an agent session meets on a real map.
 */
const MAPS = [
  { id: 'wonder-campaign_03_03', rules: 125, subMaps: 3 },
  { id: 'walhalla', rules: 526, subMaps: 0 },
] as const;

interface Measured {
  readonly map: string;
  readonly tool: string;
  readonly chars: number;
  readonly ms: number;
}

const measured: Measured[] = [];

afterAll(() => {
  const rows = measured.map(({ map, tool, chars, ms }) => `${map} | ${tool} | ${chars} | ${ms.toFixed(0)}`);
  console.info(['editor agent on real maps: map | tool | chars | ms', ...rows].join('\n'));
});

async function timed(host: AgentHost, map: string, tool: string, args: unknown) {
  const start = performance.now();
  const reply = await host.call(tool, args);
  measured.push({ map, tool, chars: reply.text.length, ms: performance.now() - start });
  expect(reply.text.length).toBeLessThanOrEqual(HARD_CAP_CHARS);
  return reply;
}

const scopesOf = (model: MapModel): readonly (SubMapId | null)[] => [null, ...model.subMaps.keys()];

/** Every rule of `model` whose fold does not read back as stored, by scope and id. */
function foldMisses(model: MapModel): string[] {
  const misses: string[] = [];
  for (const scope of scopesOf(model)) {
    const { script } = scopeOf(model, scope);
    const own = ownGroups(script);
    for (const folder of script.folders) {
      for (const rule of folder.rules) {
        const back = unfoldRule(foldRule(rule, folder.id, own).rule, rule);
        const stored = JSON.parse(JSON.stringify(rule));
        const read = back.ok ? JSON.parse(JSON.stringify(back.rule)) : back.refusal;
        if (!back.ok || back.readBack !== null || !isDeepStrictEqual(read, stored))
          misses.push(
            `${scope ?? MAIN_SCOPE}:${rule.id} ${JSON.stringify(read)} vs ${JSON.stringify(stored)}`,
          );
      }
    }
  }
  return misses;
}

const ruleCount = (model: MapModel, scope: SubMapId | null): number =>
  scopeOf(model, scope).script.folders.reduce((sum, folder) => sum + folder.rules.length, 0);

describe.runIf(hasRealIr())('the editor agent on converted maps', () => {
  for (const { id, rules, subMaps } of MAPS) {
    it(`reads, writes and undoes on ${id}`, async () => {
      const host = await openAgentHost(id);
      try {
        const { model, history } = host;
        expect(model.subMaps.size).toBe(subMaps);
        expect(ruleCount(model, null)).toBe(rules);
        const scope = MAIN_SCOPE;
        for (const [tool, args] of [
          ['get_map_overview', { scope }],
          ['read_script', { scope }],
          ['read_script', { scope, detail: 'full' }],
          ['find_things', { scope }],
          ['get_problems', {}],
          ['search_catalogue', { query: 'spawn soldiers at a point' }],
        ] as const) {
          const reply = await timed(host, id, tool, args);
          expect(reply.isError, reply.text).toBe(false);
        }

        const target = [...model.subMaps.keys()].at(-1) ?? null;
        const before = scopeOf(model, target).script;
        const held = ruleCount(model, target);
        const batch = {
          scope: target ?? MAIN_SCOPE,
          note: 'Add a probe rule',
          ops: [
            {
              op: 'create',
              type: 'rule',
              value: {
                label: 'Probe',
                conditions: [{ kind: 'always' }],
                actions: [{ kind: 'winMatch', seat: 0 }],
              },
            },
          ],
        };
        const applied = await timed(host, id, 'apply_edits', batch);
        expect(applied.isError, applied.text).toBe(false);
        expect(ruleCount(model, target)).toBe(held + 1);
        expect(scopeOf(model, target).script).not.toBe(before);
        history.undo();
        expect(scopeOf(model, target).script).toBe(before);

        expect(foldMisses(model)).toEqual([]);
      } finally {
        host.dispose();
      }
    });
  }
});
