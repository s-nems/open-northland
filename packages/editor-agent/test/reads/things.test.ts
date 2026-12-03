import { TextsDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { largeScript, thingsScript } from '../../../editor/test/fixtures/rules.js';
import { findThings, MAX_UNIT_ROWS } from '../../src/reads/things.js';
import { createAgentSession } from '../../src/session/index.js';
import { agentMapPort, agentModel, agentPorts } from '../support/agent-map.js';

const find = (args: unknown, ports = agentPorts()) => findThings(ports, createAgentSession(), args);
/** The rows of an answer, past its header and count. */
const rowsOf = (args: unknown, ports = agentPorts()) => find(args, ports).text.split('\n').slice(2);

describe('find_things', () => {
  it('prints one row per thing with its id, place, members and users', () => {
    expect(rowsOf({ scope: 'main', kinds: ['point', 'area', 'group', 'unit', 'signal'] })).toEqual([
      'main:p1 point "Plaża" at 10,12. used by main:r3, seat 1 plan',
      'main:a1 area "Wioska" at 20,22 range 5. used by main:r2',
      'main:a2 area at 30,32 range 8. used by seat 1 plan',
      'main:g1 people group no. 200 "Bjarni", 1 member of seat 0. used by main:r2, main:r3, seat 1 plan',
      'main:g2 buildings group no. 300, 1 member of seat 1. used by nothing',
      'main:u1 person seat 0 viking carrier at 2,2, group main:g1',
      'main:u2 building seat 1 viking hq level 0 at 4,4, group main:g2',
      'main:u3 person seat 1 viking carrier at 6,6',
      'main:sg1 signal slot 3 "Atak", sent to seat 1. used by main:r2, seat 1 plan',
    ]);
  });

  it('shows the goods a tribute asks, as its lines ask them', () => {
    const ports = agentPorts(agentMapPort(agentModel(thingsScript())));
    expect(rowsOf({ scope: 'main', kinds: ['tribute'] }, ports)).toEqual([
      'main:tr1 tribute slot 0, asks 20 wood. used by main:r2, main:r4, main:r5',
    ]);
  });

  it('quotes a text in the main language and names the map languages it lacks', () => {
    const model = agentModel();
    const { texts } = model.main;
    const written = TextsDocument.parse({
      ...texts,
      texts: { t1: { pol: 'Witaj' }, t2: { pol: 'Bywaj', eng: 'Farewell' } },
    });
    model.setDocument(null, 'texts', written, ['texts']);
    expect(rowsOf({ scope: 'main', kinds: ['text'] }, agentPorts(agentMapPort(model)))).toEqual([
      'main:t1 text pol "Witaj"; missing eng. used by main:r2, main:r4, page main:pg1',
      'main:t2 text pol "Bywaj". used by nothing',
    ]);
  });

  it('filters by seat, distance, label and what a rule names', () => {
    expect(rowsOf({ scope: 'main', seat: 1 })).toEqual([
      'main:g2 buildings group no. 300, 1 member of seat 1. used by nothing',
      'main:u2 building seat 1 viking hq level 0 at 4,4, group main:g2',
      'main:u3 person seat 1 viking carrier at 6,6',
    ]);
    const near = rowsOf({ scope: 'main', within: { node: '5,5', distance: 2 } });
    expect(near.map((row) => row.split(' ')[0])).toEqual(['main:u2', 'main:u3']);
    expect(rowsOf({ scope: 'main', label_like: 'wIOS' })).toEqual([
      'main:a1 area "Wioska" at 20,22 range 5. used by main:r2',
    ]);
    const named = rowsOf({ scope: 'main', uses_of: 'main:r2' }).map((row) => row.split(' ')[0]);
    expect(named).toEqual(['main:a1', 'main:g1', 'main:sg1', 'main:tr1', 'main:t1']);
  });

  it('finds what nothing names, a group with members left out', () => {
    expect(rowsOf({ scope: 's1', unused: true })).toEqual([
      's1:pg1 page "Strona 1" (editor page). used by nothing',
    ]);
  });

  it('counts units by seat and kind past its threshold and says how to narrow', () => {
    const ports = agentPorts(agentMapPort(agentModel(largeScript(), { subMaps: false })));
    const lines = find({ kinds: ['unit'] }, ports).text.split('\n');
    expect(lines[2]).toMatch(
      new RegExp(`^2422 units match, more than ${MAX_UNIT_ROWS}: .*Narrow with seat, within or label_like`),
    );
    expect(lines.slice(3)).toEqual([
      'seat 0 person viking carrier: 808',
      'seat 1 person viking carrier: 807',
      'seat 2 person viking carrier: 807',
    ]);
    const few = find({ kinds: ['unit'], within: { node: { hx: 10, hy: 3 }, distance: 1 } }, ports).text.split(
      '\n',
    );
    expect(few[2]).toMatch(/^u\d+ person seat \d viking carrier at \d+,\d+, group g\d+$/);
  });

  it('refuses a uses_of that is no rule, with the nearest rules', () => {
    const reply = find({ scope: 'main', uses_of: 'g1' });
    expect(reply.isError).toBe(true);
    expect(reply.text).toContain('unknownId  "g1" is no rule id of this scope. Nearest: main:');
  });
});
