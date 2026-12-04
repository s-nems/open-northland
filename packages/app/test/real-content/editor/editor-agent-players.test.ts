import type { SubMapId } from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import { planOf, seatControl } from '@open-northland/editor/players';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { openAgentHost } from './agent-host.js';

/**
 * read_players and plan writes on a converted campaign map: every seat's plan of every scope reads with
 * its rows, and a replace with the plan as read_players prints it leaves the stored plan as it was.
 */
const MAP = 'wonder-campaign_03_03';
const PLANNED_CONTROLS: ReadonlySet<string> = new Set(['computer', 'mapAi']);

describe.runIf(hasRealIr())('read_players and plan writes on a converted map', () => {
  it(`reads every seat's plan on ${MAP} and writes each back unchanged`, async () => {
    const host = await openAgentHost(MAP);
    try {
      const scopes: (SubMapId | null)[] = [null, ...host.model.subMaps.keys()];
      let planned = 0;
      let rewritten = 0;
      for (const scope of scopes) {
        const scopeName = scope ?? 'main';
        const { script } = scopeOf(host.model, scope);
        for (const { seat } of script.computer) {
          planned++;
          const read = await host.call('read_players', { scope: scopeName, seat, detail: 'full' });
          expect(read.isError, read.text).toBe(false);
          const stored = planOf(scopeOf(host.model, scope).script, seat);
          if (stored === undefined) throw new Error(`seat ${seat} lost its plan`);
          expect(read.text).toContain(`conditions (${stored.conditions.length}):`);
          expect(read.text).toContain(`tasks (${stored.tasks.length}):`);
          const entry = script.seats.find((each) => each.seat === seat);
          if (entry === undefined || !PLANNED_CONTROLS.has(seatControl(script, entry))) continue;
          const etag = /plan of seat \d+ \| etag (\w+)/.exec(read.text)?.[1];
          const json = /^json: (.*)$/m.exec(read.text)?.[1];
          if (etag === undefined || json === undefined)
            throw new Error(`read_players printed no etag or json:\n${read.text}`);
          const { seat: _, ...value } = JSON.parse(json) as Record<string, unknown>;
          const written = await host.call('apply_edits', {
            scope: scopeName,
            note: `Rewrite seat ${seat}'s plan`,
            ops: [{ op: 'replace', type: 'plan', id: seat, if_match: etag, value }],
          });
          expect(written.isError, written.text).toBe(false);
          expect(planOf(scopeOf(host.model, scope).script, seat)).toEqual(stored);
          rewritten++;
        }
      }
      expect(planned).toBeGreaterThan(0);
      expect(rewritten).toBeGreaterThan(0);
    } finally {
      host.dispose();
    }
  });
});
