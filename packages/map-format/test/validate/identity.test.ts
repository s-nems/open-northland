import { describe, expect, it } from 'vitest';
import { MAX_REFUSED_ENTRIES } from '../../src/bounded.js';
import { computerSeat } from '../computer-seat.js';
import { briefing, draft, meta, PERSON, picture, refusalsOf, rule, SEAT, script, subMap } from './fixture.js';

const refused = (fields: Record<string, unknown>) => refusalsOf(draft({ script: script(fields) }));
const group = (id: string, kind: string, number: number) => ({ id, kind, number });

describe('identity stage', () => {
  it('lists a seat once in the roster, the lobby table and the computer seats', () => {
    expect(refused({ seats: [SEAT, { ...SEAT, color: 'red' }] })).toEqual([
      'identity.repeatedSeat @ script seats.1.seat',
    ]);
    const offer = { seat: 0, allowed: ['human', 'none', 'human'] };
    const lobby = {
      offers: [offer, { seat: 0, allowed: [] }],
      hidden: [2, 2],
    };
    expect(refused({ lobby })).toEqual([
      'identity.repeatedSeat @ script lobby.offers.1.seat',
      'identity.repeatedValue @ script lobby.offers.0.allowed.1',
      'identity.repeatedSeat @ script lobby.hidden.1',
    ]);
    const places = [
      { id: 'a2', kind: 'area', hx: 1, hy: 1, range: 2 },
      { id: 'p1', kind: 'point', hx: 1, hy: 1 },
    ];
    const twice = { ...computerSeat(0), switchedOff: ['military', 'military'] };
    expect(refused({ places, computer: [twice, computerSeat(0)] })).toEqual([
      'identity.repeatedSeat @ script computer.1.seat',
      'identity.repeatedValue @ script computer.0.switchedOff.1',
    ]);
  });

  it('lists a menu list once, and a seat once in the seats a mechanic names', () => {
    const listing = { types: ['demo', 'singlePlayer', 'demo'] };
    expect(refusalsOf(draft({ meta: meta({ listing }) }))).toEqual([
      'identity.repeatedValue @ meta listing.types.2',
    ]);
    const steps = [{ atSeconds: 1, grants: [{ goods: ['wood'] }] }];
    const modules = { gearSchedule: { seats: [0, 0], steps }, deathDrops: { withheldSeats: [0, 0] } };
    expect(refused({ modules })).toEqual([
      'identity.repeatedSeat @ script modules.gearSchedule.seats.1',
      'identity.repeatedSeat @ script modules.deathDrops.withheldSeats.1',
    ]);
  });

  it('gives each id to one thing of its scope', () => {
    const point = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
    const fields = {
      places: [point, point],
      groups: [group('g1', 'people', 1), group('g1', 'vehicles', 1)],
      units: [PERSON, PERSON],
      signals: [
        { id: 'sg1', slot: 1 },
        { id: 'sg1', slot: 2 },
      ],
      tributes: [
        { id: 'tr1', slot: 1 },
        { id: 'tr1', slot: 2 },
      ],
      folders: [
        { id: 'f1', rules: [rule('r1', [], [])] },
        { id: 'f1', rules: [rule('r1', [], [])] },
      ],
    };
    expect(refused(fields)).toEqual([
      'identity.repeatedId @ script places.1.id',
      'identity.repeatedId @ script groups.1.id',
      'identity.repeatedId @ script signals.1.id',
      'identity.repeatedId @ script tributes.1.id',
      'identity.repeatedId @ script units.1.id',
      'identity.repeatedId @ script folders.1.id',
      'identity.repeatedId @ script folders.1.rules.0.id',
    ]);
  });

  it('names as many repeats of a rule id as a list may have wrong entries, and looks no further', () => {
    const rules = new Array(3 * MAX_REFUSED_ENTRIES).fill(rule('r1', [], []));
    expect(refused({ folders: [{ id: 'f1', rules }] })).toHaveLength(MAX_REFUSED_ENTRIES);
  });

  it('numbers groups once per kind, buildings and animals sharing their numbers', () => {
    const groups = [
      group('g1', 'people', 7),
      group('g2', 'vehicles', 7),
      group('g3', 'buildings', 7),
      group('g4', 'animals', 7),
      group('g5', 'people', 7),
    ];
    expect(refused({ groups })).toEqual([
      'identity.repeatedGroupNumber @ script groups.3.number',
      'identity.repeatedGroupNumber @ script groups.4.number',
    ]);
  });

  it('holds one signal and one tribute per slot, and one condition per slot of a computer seat', () => {
    const fields = {
      signals: [
        { id: 'sg1', slot: 4 },
        { id: 'sg2', slot: 4 },
        { id: 'sg3', slot: 6 },
      ],
      tributes: [
        { id: 'tr1', slot: 0 },
        { id: 'tr2', slot: 0 },
      ],
      computer: [
        {
          ...computerSeat(0),
          tasks: [],
          conditions: [
            { slot: 4, kind: 'always' },
            { slot: 4, kind: 'timeSinceStart', seconds: 1 },
            { slot: 6, kind: 'always' },
            { kind: 'signalRaised', signal: 'sg3' },
          ],
        },
      ],
    };
    expect(refused(fields)).toEqual([
      'identity.repeatedSlot @ script signals.1.slot',
      'identity.repeatedSlot @ script tributes.1.slot',
      'identity.repeatedSlot @ script computer.0.conditions.1.slot',
      'identity.repeatedSlot @ script computer.0.conditions.3.signal',
    ]);
  });

  it('relates a pair of seats once per direction, and flags it once per kind', () => {
    const fields = {
      relations: [
        { from: 0, to: 1, stance: 'enemy' },
        { from: 1, to: 0, stance: 'enemy' },
        { from: 0, to: 1, stance: 'friend' },
      ],
      relationFlags: [
        { kind: 'hidden', a: 0, b: 1 },
        { kind: 'locked', a: 0, b: 1 },
        { kind: 'hidden', a: 0, b: 1 },
      ],
    };
    // The schema sorts both sets, so the repeat stands right after its twin.
    expect(refused(fields)).toEqual([
      'identity.repeatedRelation @ script relations.1',
      'identity.repeatedRelationFlag @ script relationFlags.2',
    ]);
  });

  it('stocks a good once in a building or a vehicle', () => {
    const stock = [
      { good: 'wood', amount: 3 },
      { good: 'wood', amount: 5 },
    ];
    const house = { id: 'u2', kind: 'building', hx: 2, hy: 2, seat: 0, house: 'Viking HQ', level: 0, stock };
    expect(refused({ units: [PERSON, house] })).toEqual([
      'identity.repeatedGood @ script units.1.stock.1.good',
    ]);
  });

  it('names a page, a page label, an asset and a sub-map once', () => {
    const page = (id: string, label: string) => ({ id, label, layout: [] });
    const pages = briefing([page('pg1', 'Wstęp'), page('pg1', 'Koniec'), page('pg2', 'Wstęp')]);
    expect(refusalsOf(draft({ briefing: pages }))).toEqual([
      'identity.repeatedId @ briefing pages.1.id',
      'identity.repeatedPageLabel @ briefing pages.2.label',
    ]);
    const { id, file, row } = picture(1);
    const twice = meta({ assets: [row, row], picture: id });
    expect(refusalsOf(draft({ meta: twice, assets: { [id]: file } }))).toEqual([
      'identity.repeatedAsset @ meta assets.1.id',
    ]);
    const cave = { id: 's1', title: { pol: 'Jaskinia' } };
    expect(
      refusalsOf(draft({ meta: meta({ subMaps: [cave, cave] }), subMaps: { s1: subMap('s1') } })),
    ).toEqual(['identity.repeatedId @ meta subMaps.1.id']);
  });
});
