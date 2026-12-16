import { describe, expect, it } from 'vitest';
import { MAX_REFUSED_ENTRIES } from '../../src/bounded.js';
import { computerSeat } from '../computer-seat.js';
import {
  briefing,
  draft,
  meta,
  multiplayerMeta,
  PERSON,
  picture,
  refusalsOf,
  rule,
  SEAT,
  script,
  subMap,
} from './fixture.js';

const refused = (fields: Record<string, unknown>) =>
  refusalsOf(draft({ script: script(fields), ...('lobby' in fields ? { meta: multiplayerMeta() } : {}) }));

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

  it('lists a menu list once', () => {
    const listing = { types: ['demo', 'singlePlayer', 'demo'] };
    expect(refusalsOf(draft({ meta: meta({ listing }) }))).toEqual([
      'identity.repeatedValue @ meta listing.types.2',
    ]);
  });

  it('gives each id to one thing of its scope', () => {
    const point = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
    const fields = {
      places: [point, point],
      // Each kind numbers apart: an animals group of a buildings group's number is another id.
      groups: [
        { id: 'gb5', kind: 'buildings' },
        { id: 'ga5', kind: 'animals' },
        { id: 'gb5', kind: 'buildings' },
      ],
      units: [PERSON, PERSON],
      signals: [{ id: 'sg1' }, { id: 'sg1' }],
      tributes: [{ id: 'tr1' }, { id: 'tr1' }],
      folders: [
        { id: 'f1', rules: [rule('r1', [], [])] },
        { id: 'f1', rules: [rule('r1', [], [])] },
      ],
    };
    expect(refused(fields)).toEqual([
      'identity.repeatedId @ script places.1.id',
      'identity.repeatedId @ script groups.2.id',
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

  it('holds one condition per slot of a computer seat, a waited signal taking its own', () => {
    const fields = {
      signals: [{ id: 'sg3' }, { id: 'sg6' }],
      computer: [
        {
          ...computerSeat(0),
          tasks: [],
          conditions: [
            { id: 'c4', kind: 'always' },
            { id: 'c4', kind: 'timeSinceStart', seconds: 1 },
            { id: 'c3', kind: 'always' },
            { kind: 'signalRaised', signal: 'sg3' },
            { kind: 'signalRaised', signal: 'sg6' },
            { kind: 'signalRaised', signal: 'sg6' },
          ],
        },
      ],
    };
    expect(refused(fields)).toEqual([
      'identity.repeatedId @ script computer.0.conditions.1.id',
      'identity.repeatedSlot @ script computer.0.conditions.3.signal',
      'identity.repeatedSlot @ script computer.0.conditions.5.signal',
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
    const house = {
      id: 'u2',
      kind: 'building',
      hx: 2,
      hy: 2,
      seat: 0,
      houseType: 'headquarters',
      set: 'viking',
      variant: 'ship',
      stock,
    };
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

describe('the identity of counters and lists of rules', () => {
  it('gives each counter its own id and lists a rule once among those a line draws', () => {
    const counters = [
      { id: 'ct1', start: 0 },
      { id: 'ct1', start: 2 },
    ];
    const drawing = rule('r1', [], [{ kind: 'switchOnRandomRules', rules: ['r1', 'r1'], count: 1 }]);
    expect(refused({ counters, folders: [{ id: 'f1', rules: [drawing] }] })).toEqual([
      'identity.repeatedId @ script counters.1.id',
      'identity.repeatedValue @ script folders.0.rules.0.actions.0.rules.1',
    ]);
  });

  it('lists the counters a map shares in its main script alone, and names each value of one once', () => {
    const named = (id: string) => ({
      id,
      start: 0,
      values: [
        { value: 1, label: 'miecz' },
        { value: 1, label: 'tarcza' },
      ],
    });
    expect(refused({ counters: [named('ct1')], sharedCounters: [named('sc1')] })).toEqual([
      'identity.repeatedValue @ script counters.0.values.1.value',
      'identity.repeatedValue @ script sharedCounters.0.values.1.value',
    ]);
    const sharing = script({ sharedCounters: [{ id: 'sc1', start: 0 }] }, 's1');
    expect(
      refusalsOf(
        draft({
          meta: meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] }),
          subMaps: { s1: subMap('s1', { script: sharing }) },
        }),
      ),
    ).toEqual(['identity.sharedOffMain @ s1/script sharedCounters']);
  });

  it('refuses an option that offers a value twice, one of a sub-map and one past the most a map gives', () => {
    const option = (values: readonly number[]) => ({
      title: 't1',
      choices: values.map((value) => ({ value, title: 't1' })),
    });
    expect(refused({ counters: [{ id: 'ct1', start: 0, option: option([1, 1]) }] })).toEqual([
      'identity.repeatedValue @ script counters.0.option.choices.1.value',
    ]);
    const many = Array.from({ length: 17 }, (_, at) => ({ id: `ct${at}`, start: 0, option: option([0, 1]) }));
    expect(refused({ counters: many })).toEqual(['identity.tooManyOptions @ script counters.16.option']);
    const offering = script({ counters: [{ id: 'ct1', start: 0, option: option([0, 1]) }] }, 's1');
    expect(
      refusalsOf(
        draft({
          meta: meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] }),
          subMaps: { s1: subMap('s1', { script: offering }) },
        }),
      ),
    ).toContain('identity.optionOffMain @ s1/script counters.0.option');
  });
});
