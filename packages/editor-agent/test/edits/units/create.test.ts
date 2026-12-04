import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../../src/edits/index.js';
import { MAX_BATCH_UNITS } from '../../../src/edits/units/layout.js';
import { MAX_UNIT_COUNT } from '../../../src/edits/units/value.js';
import { createAgentSession } from '../../../src/session/index.js';
import { agentMapPort, agentPorts } from '../../support/agent-map.js';
import { handPlacement, terrainModel, terrainPorts } from '../../support/terrain-map.js';

/** How many searches of one batch may find no node before the rest go unsearched, as the layout
 *  keeps it. */
const MISSED_SEARCHES = 8;

const apply = (ops: readonly unknown[], ports = terrainPorts()) =>
  applyEdits(ports, createAgentSession(), { note: 'Units', ops });

const person = (at: unknown, more: Readonly<Record<string, unknown>> = {}) => ({
  op: 'create',
  type: 'unit',
  value: { kind: 'person', seat: 0, job: 'carrier', at, ...more },
});

/** The rows of an answer after its header and summary line, up to the check delta. */
function body(text: string): string[] {
  const rows = text.split('\n').slice(2);
  const checks = rows.findIndex((line) => line.startsWith('checks'));
  return checks < 0 ? rows : rows.slice(0, checks);
}

describe('apply_edits creating units over the ground', () => {
  it("stands a person on a node the editor takes him on, of the seat's people", async () => {
    const reply = await apply([person('6,10')]);
    expect(reply.isError).toBe(false);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "u5 carrier of seat 0 at 6,10 | new",
      ]
    `);
  });

  it('refuses a node on water, naming why and the nearest node that takes the person', async () => {
    const reply = await apply([person('20,14')]);
    expect(reply.isError).toBe(true);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "ops[0].value.at  cannotStand  got "20,14": a person may not stand there (water). Nearest node that takes it: 17,14; find_spots gives more.",
      ]
    `);
  });

  it('stands a person on the nearest node round an anchor, and says where', async () => {
    const reply = await apply([person({ near: { seat: 1 } }, { seat: 1 })]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "u5 carrier of seat 1 at 29,13 | new",
        "note: u5 stands at 29,13, the nearest node to seat 1's first unit u3 at 30,14 (it has no headquarters) that takes it.",
      ]
    `);
  });

  it('stands a count of people on as many distinct nodes round the anchor', async () => {
    const reply = await apply([person({ near: 'p1' }, { count: 5 })]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "u5-u9 (5) carrier of seat 0 at 6,10 5,9 6,9 5,10 7,10 | new",
        "note: u5 and the 4 after it stand on the nearest nodes to p1 (point "Hill" at 6,10) that take them.",
      ]
    `);
  });

  it('names a new unit by its $name in the answer, and refuses the name where a stored unit is taken', async () => {
    const named = { ...person('6,10'), as: '$u' };
    const reply = await apply([named]);
    const used = await apply([named, { op: 'patch', type: 'unit', id: '$u', value: { label: 'Bjorn' } }]);

    expect(reply.text.split('\n')[2]).toBe('names: $u=u5');
    expect(body(used.text)).toEqual([
      'ops[1].id  newInBatch  "$u" is the unit ops[0] creates; write it whole in that create.',
      'Read search_catalogue concept "ops" (newInBatch).',
    ]);
  });

  it('refuses a count past the cap or on a kind that takes none before it gives ids', async () => {
    const huge = 200_000;
    const building = {
      op: 'create',
      type: 'unit',
      value: { kind: 'building', seat: 1, building: 'headquarters', at: '2,2', count: huge },
    };
    const reply = await apply([building, person('6,10', { count: huge })]);
    expect(reply.isError).toBe(true);
    expect(body(reply.text)).toEqual([
      'ops[0].value.count  invalidValue  A building takes no count; it takes kind, seat, at, group, label, building, stage.',
      `ops[1].value.count  invalidValue  got ${huge}. count takes 1 to 50 people.`,
    ]);
  });

  it('stops searching once a batch missed too often, and refuses more units than a call stands', async () => {
    const squads = (count: number, at: object = { near: 'p1' }) =>
      Array.from({ length: count }, () => person(at, { count: MAX_UNIT_COUNT }));
    const missed = await apply(squads(MISSED_SEARCHES + 1, { near: 'p1', max_distance: 0 }));
    const rows = body(missed.text);
    expect(rows[0]).toMatch(/^ops\[0\]\.value\.at {2}noSpot {2}Only 1 of 50 nodes take a person/u);
    expect(rows.at(-1)).toBe(
      `ops[${MISSED_SEARCHES}].value.at  notSearched  ${MISSED_SEARCHES} placements of this batch found no node already; fix those, then send this one again.`,
    );

    const crowd = await apply(squads(MAX_BATCH_UNITS / MAX_UNIT_COUNT + 1));
    expect(body(crowd.text)).toContain(
      `ops[${MAX_BATCH_UNITS / MAX_UNIT_COUNT}]  tooManyUnits  the batch stands ${MAX_BATCH_UNITS + MAX_UNIT_COUNT} units with this op. A call stands at most ${MAX_BATCH_UNITS}: send the rest in another call.`,
    );
  });

  it('stands a person halfway along the walk between two anchors, as find_spots starts there', async () => {
    const reply = await apply([person({ near: { between: ['p1', '10,16'] } })]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "u5 carrier of seat 0 at 7,14 | new",
        "note: u5 stands at 7,14, the nearest node to node 7,14, halfway from p1 (point "Hill" at 6,10) to node 10,16 along the walk of 8 steps that takes it.",
      ]
    `);
  });

  it('stands a building of the seat with its footprint and door, and refuses one that does not fit', async () => {
    const building = (at: unknown) => ({
      op: 'create',
      type: 'unit',
      value: { kind: 'building', seat: 1, building: 'headquarters', at },
    });
    const near = await apply([building({ near: { seat: 1 } })]);
    expect(body(near.text)).toMatchInlineSnapshot(`
      [
        "u5 headquarters of set viking of seat 1 at 30,13 | new",
        "note: u5 stands at 30,13, the nearest node to seat 1's first unit u3 at 30,14 (it has no headquarters) that takes it.",
      ]
    `);
    const over = await apply([{ ...building('9,14'), value: { ...building('9,14').value, seat: 0 } }]);
    expect(over.isError).toBe(true);
    expect(body(over.text)).toMatchInlineSnapshot(`
      [
        "ops[0].value.at  cannotStand  got "9,14": a headquarters of set viking may not stand there (blocked: u1 stands in its way). Nearest node that takes it: 9,12 (door 9,14); find_spots gives more.",
      ]
    `);
  });

  it('never stands two units of one batch on each other', async () => {
    const exact = await apply([person('6,10'), person('6,10')]);
    expect(exact.isError).toBe(true);
    expect(body(exact.text)).toMatchInlineSnapshot(`
      [
        "ops[1].value.at  cannotStand  got "6,10": a person may not stand there (blocked: u5 stands in its way). Nearest node that takes it: 5,9; find_spots gives more.",
      ]
    `);
    const near = await apply([person({ near: 'p1' }), person({ near: 'p1' })]);
    expect(body(near.text)).toMatchInlineSnapshot(`
      [
        "u5 carrier of seat 0 at 6,10 | new",
        "u6 carrier of seat 0 at 5,9 | new",
        "note: u5 stands at 6,10, the nearest node to p1 (point "Hill" at 6,10) that takes it.",
        "note: u6 stands at 5,9, the nearest node to p1 (point "Hill" at 6,10) that takes it.",
      ]
    `);
  });

  it('refuses names the data pack lacks with the nearest ones, and a seat the scope lacks', async () => {
    const reply = await apply([person('6,10', { job: 'carier', seat: 7 })]);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "ops[0].value.seat  unknownSeat  got 7. This scope has the seats 0, 1.",
        "ops[0].value.job  contentNames.missing  got "carier". Nearest: carrier.",
      ]
    `);
  });

  it('refuses to stand units while the host has no ground', async () => {
    const ports = agentPorts(agentMapPort(terrainModel()), handPlacement(null));
    const reply = await apply([person('6,10')], ports);
    expect(body(reply.text)).toMatchInlineSnapshot(`
      [
        "ops[0]  terrainUnavailable  The test host has no ground for this scope. A unit stands only where the editor's placement takes it; call again after other work.",
      ]
    `);
  });
});
