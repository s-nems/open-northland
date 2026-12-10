import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { buildProblemReport } from '../../../src/check/report.js';
import { SUB_MAP } from '../../fixtures/map.js';
import { playersScript, seatRow } from '../../fixtures/players.js';
import { checked, findingsOf, MONSTER, mapOf } from '../../support/check-findings.js';

const person = (id: string, seat: number) =>
  ({ id, kind: 'person', hx: 2, hy: 2, seat, profession: 'carrier' }) as const;
const hq = (id: string, seat: number) =>
  ({ id, kind: 'building', hx: 4, hy: 4, seat, houseType: 'viking hq', set: 'viking' }) as const;

describe('the seat checks', () => {
  it('lists the first steps while the map has no player, and none once it has one', () => {
    expect(checked(mapOf(playersScript())).map((row) => row.check)).toEqual([
      'players.addPlayers',
      'players.placeStarts',
      'texts.writeDescription',
    ]);
    const one = mapOf(playersScript({ seats: [seatRow(0, 'blue', { control: 'human' })] }));
    expect(checked(one).map((row) => row.check)).not.toContain('players.addPlayers');
  });

  it("names a computer's seat that nothing gives a unit, but not a person's, which the game refuses itself", () => {
    const named = mapOf(
      playersScript({
        seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')],
        units: [person('u0', 0)],
        folders: [
          {
            id: 'f1',
            rules: [
              {
                id: 'r1',
                active: true,
                require: 'all',
                conditions: [],
                actions: [{ kind: 'loseMatch', seat: 1 }],
              },
            ],
          },
        ],
      }),
    );
    expect(checked(named, 'players.computerWithoutUnit')).toEqual([]);
    const model = mapOf(
      playersScript({
        seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red'), seatRow(2, 'green')],
        units: [person('u1', 2)],
      }),
    );
    expect(checked(model, 'players.computerWithoutUnit')).toEqual([
      {
        check: 'players.computerWithoutUnit',
        subject: '/seat1',
        message: 'players.computerWithoutUnit',
        params: {},
        to: { kind: 'seat', seat: 1 },
      },
    ]);
  });

  it('names a seat a person may take on a skirmish with units but no headquarters, never on a scenario', () => {
    const script = playersScript({
      seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red', { control: 'human' })],
      units: [person('u1', 0), hq('u2', 1)],
    });
    const scenario = mapOf(script);
    expect(checked(scenario, 'players.noHeadquarters')).toEqual([]);
    scenario.setEditor({ ...scenario.editor, kind: 'skirmish' }, ['seats']);
    expect(checked(scenario, 'players.noHeadquarters').map((row) => row.subject)).toEqual(['/seat0']);
  });

  it('names a closed seat that owns units or that the rules the game plays name', () => {
    const rule = (id: string, skip: boolean) => ({
      id,
      active: true,
      require: 'all',
      conditions: [{ kind: 'seatDefeated', seat: 1 }],
      actions: [],
      ...(skip ? { skip: true } : {}),
    });
    const model = mapOf(
      playersScript({
        seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red', { control: 'none' })],
        units: [person('u1', 0), person('u2', 1), person('u3', 1)],
        folders: [{ id: 'f1', rules: [rule('r1', false), rule('r2', false), rule('r3', true)] }],
      }),
    );
    expect(checked(model).filter((row) => row.check.startsWith('players.closed'))).toEqual([
      {
        check: 'players.closedWithUnits',
        subject: '/seat1',
        message: 'players.closedWithUnits',
        params: { seat: 1, units: 2 },
        to: { kind: 'seat', seat: 1 },
      },
      {
        check: 'players.closedNamedByRules',
        subject: '/seat1',
        message: 'players.closedNamedByRules',
        params: { seat: 1, rules: 2 },
        to: { kind: 'seat', seat: 1 },
      },
    ]);
  });

  it('names trade offers at the buildings of a seat no computer runs', () => {
    const offers = (seat: number) =>
      playersScript({
        seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')],
        units: [person('u0', 0), { ...hq('u1', seat), group: 'gb300' }, person('u2', 1)],
        groups: [
          {
            id: 'gb300',
            kind: 'buildings',
            trades: [{ give: { good: 'wood', amount: 10 }, take: { good: 'iron', amount: 2 } }],
          },
        ],
      });
    expect(checked(mapOf(offers(1)), 'players.offerAtNoComputer')).toEqual([]);
    expect(checked(mapOf(offers(0)), 'players.offerAtNoComputer').map((row) => row.subject)).toEqual([
      '/seat0',
    ]);
  });

  it('names a defence that takes soldiers without a cap, which the game gives nobody, leading to its cap', () => {
    const plan = (tasks: readonly object[]) =>
      mapOf(
        playersScript({
          seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red')],
          places: [{ id: 'a1', kind: 'area', hx: 4, hy: 4, range: 2 }],
          computer: [
            {
              seat: 1,
              conditions: [],
              tasks,
            },
          ],
        }),
      );
    const defend = { kind: 'defend', weight: 1, condition: 'always', area: 'a1' };
    expect(
      checked(
        plan([
          { ...defend, soldiers: { min: 0 } },
          { ...defend, soldiers: { min: 3, max: 5 } },
        ]),
        'players.defendWithoutCap',
      ),
    ).toEqual([]);
    const attack = { ...defend, kind: 'attack', soldiers: { min: 3 }, rally: null, orders: 'attack' };
    expect(checked(plan([attack, { ...defend, soldiers: { min: 3 } }]), 'players.defendWithoutCap')).toEqual([
      {
        check: 'players.defendWithoutCap',
        subject: '/seat1',
        message: 'players.defendWithoutCap',
        params: { seat: 1, task: 2, min: 3 },
        to: { kind: 'plan', seat: 1, path: ['tasks', 1, 'soldiers', 'max'] },
      },
    ]);
    // A least past the most gets nobody either, whatever the task.
    const band = (min: number) => plan([{ ...attack, soldiers: { min, max: 5 } }]);
    expect(checked(band(5), 'players.bandLeastPastMost')).toEqual([]);
    expect(checked(band(6), 'players.bandLeastPastMost')).toMatchObject([
      { params: { seat: 1, task: 1, min: 6, max: 5 }, to: { path: ['tasks', 0, 'soldiers', 'max'] } },
    ]);
    // Attacks on one area pool their bounds, so the pair may still get soldiers.
    const pair = plan([
      { ...attack, soldiers: { min: 6, max: 5 } },
      { ...attack, soldiers: { min: 0, max: 10 } },
    ]);
    expect(checked(pair, 'players.bandLeastPastMost')).toEqual([]);
  });

  it("names a seat's buildings of another people's set, counted, and none of its own or a shared set", () => {
    const frankHome = (id: string) => ({ ...hq(id, 0), hx: 8, houseType: 'home', set: 'frank' });
    const model = mapOf(
      playersScript({
        seats: [seatRow(0, 'blue', { control: 'human' }), seatRow(1, 'red', { tribe: MONSTER })],
        units: [
          hq('u0', 0),
          frankHome('u1'),
          frankHome('u2'),
          // A wall of the set every nation shares is no people's.
          { ...hq('u3', 0), hx: 12, houseType: 'wall', set: 'walls' },
          // A monster people has no buildings of its own, so none of its seat's is foreign.
          { ...frankHome('u4'), seat: 1 },
        ],
      }),
    );
    expect(checked(model, 'players.foreignBuildings')).toEqual([
      {
        check: 'players.foreignBuildings',
        subject: '/seat0',
        message: 'players.foreignBuildings',
        params: { seat: 0, buildings: 2 },
        to: { kind: 'seat', seat: 0 },
      },
    ]);
  });
});

describe('the seat checks of a sub-map', () => {
  it('ask a sub-map without players for players without blocking play, and name its seats under it', () => {
    const model = mapOf(
      playersScript({ seats: [seatRow(0, 'blue', { control: 'human' })], units: [hq('u0', 0)] }),
    );
    const header = {
      document: 'script',
      format: MAP_FORMAT_VERSION,
      map: model.meta.header.map,
      subMap: SUB_MAP,
    } as const;
    model.setDocument(SUB_MAP, 'script', playersScript({ header }), ['seats']);
    expect(checked(model, 'players.subMapWithoutPlayers')).toMatchObject([
      { subject: `${SUB_MAP}/map`, to: { kind: 'players' } },
    ]);
    expect(checked(model).map(({ check }) => check)).not.toContain('players.addPlayers');
    const [row] = buildProblemReport(findingsOf(model), []).filter(
      ({ check }) => check === 'players.subMapWithoutPlayers',
    );
    expect([row?.section, row?.blocksPlay]).toEqual(['todo', false]);
    model.setDocument(SUB_MAP, 'script', playersScript({ header, seats: [seatRow(1, 'red')] }), ['seats']);
    expect(checked(model, 'players.computerWithoutUnit')).toMatchObject([
      { subject: `${SUB_MAP}/seat1`, to: { kind: 'seat', seat: 1 } },
    ]);
  });
});
