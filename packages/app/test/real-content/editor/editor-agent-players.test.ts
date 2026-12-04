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

  it(`says on ${MAP} what each attacked area holds at the start, whom an eliminate ending waits for, and finds goods by other names`, async () => {
    const host = await openAgentHost(MAP);
    try {
      const { script } = scopeOf(host.model, null);
      const attackers = script.computer.filter((plan) => plan.tasks.some((task) => task.kind === 'attack'));
      expect(attackers.length).toBeGreaterThan(0);
      for (const { seat } of attackers) {
        const read = await host.call('read_players', { scope: 'main', seat });
        const rows = read.text.split('\n').filter((line) => / attack[ :]/.test(line));
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) expect(row).toMatch(/; its area holds (no unit )?at the start/);
      }
      const players = await host.call('read_players', { scope: 'main' });
      const etag = /^Ending .*\| etag (\w+)/m.exec(players.text)?.[1];
      const ending = await host.call('apply_edits', {
        scope: 'main',
        dry_run: true,
        note: 'Eliminate',
        ops: [{ op: 'replace', type: 'ending', if_match: etag, value: { choice: 'eliminate' } }],
      });
      expect(ending.text).toMatch(
        /ending: Player \d+ wins once players? [\d, ]+ (is|are) defeated \(out of people/,
      );
      const plank = await host.call('search_catalogue', { query: 'plank', in: 'good' });
      expect(plank.text).toMatch(
        /^Nothing matches "plank" in good: the game has no such good\. Every good it has \(\d+\):\n/,
      );
      const polish = await host.call('search_catalogue', { query: 'drewno', in: 'good' });
      expect(polish.text).toContain('good wood');
    } finally {
      host.dispose();
    }
  });
});
