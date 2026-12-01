import { describe, expect, it } from 'vitest';
import { liftIni } from '../support/script.js';

const ROSTER =
  '[playerdata]\n' +
  'player 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
  'player 1 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED\n' +
  'player 2 #PLAYER_TYPE_NONE #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_GREEN\n';

describe('roster', () => {
  it('lifts the seats with their names and flags, the relations and the locks', () => {
    const lifted = liftIni(
      `${ROSTER}diplomacy 0 1 #DIPLOMACY_STATE_ENEMY\ndiplomacy 0 1 #DIPLOMACY_STATE_FRIEND\n` +
        'diplomacy 1 0 #DIPLOMACY_STATE_FRIEND\ndiplomacy 1 1 #DIPLOMACY_STATE_FRIEND\n' +
        'diplomacy 4 20 #DIPLOMACY_STATE_ENEMY\nnoseenfirstmessage 1 0\n' +
        '[playermisc]\nnametribe 0 50\nnametribe 0 51\nnametribeshort 0 60\nnametribe 9 70\n' +
        'playerneverdies 1 0\nplayerhideinmenu 2\nrelationhide 1 0\nrelationhide 0 1\nrelationnotchangeable 2 2\n' +
        'noseenfirstmessage 0 1\nsomething 1 2\n',
    );
    expect(lifted.document.seats).toEqual([
      { seat: 0, type: 'human', tribe: 'viking', colour: 'blue', name: 't50', shortName: 't60' },
      // Of the seats a `playerneverdies` line lists the game reads the first.
      { seat: 1, type: 'computer', tribe: 'frank', colour: 'red', neverDies: true },
      { seat: 2, type: 'none', tribe: 'viking', colour: 'green' },
    ]);
    // A pair written again takes the later stance; a lock holds its pair once, the lower seat first.
    expect(lifted.document.relations).toEqual([
      { from: 0, to: 1, stance: 'friend' },
      { from: 1, to: 0, stance: 'friend' },
    ]);
    expect(lifted.document.relationLocks).toEqual([
      { kind: 'hide', a: 0, b: 1 },
      { kind: 'noFirstSeenMessage', a: 0, b: 1 },
    ]);
    // A pair of one seat and a row past the seats keep their numbers; the lines nothing reads follow,
    // the seat line the lobby's hidden seats stand in for among them.
    expect(lifted.document.unparsed).toEqual([
      { section: 'playermisc', key: 'relationnotchangeable', values: ['2', '2'] },
      { section: 'playerdata', key: 'diplomacy', values: ['1', '1', '1'] },
      { section: 'playerdata', key: 'diplomacy', values: ['4', '20', '3'] },
      { section: 'playermisc', key: 'playerhideinmenu', values: ['2'] },
      { section: 'playermisc', key: 'something', values: ['1', '2'] },
    ]);
    expect([...lifted.texts].sort()).toEqual(['t50', 't60']);
    expect(lifted.report.dropped).toEqual({ repeatedRow: 4, nameOfUnlistedSeat: 1 });
    expect(lifted.report.unparsed).toEqual({ undecodedLine: 2, seatPastSeats: 1, pairOfOneSeat: 2 });
  });

  it('lifts the lobby table, the match goals and what a seat starts with', () => {
    const { document } = liftIni(
      `${ROSTER}[multiplayer]\nplayeroption 0 #PLAYER_TYPE_HUMAN #PLAYER_TYPE_AI\nplayeroption 1 #PLAYER_TYPE_AI\n` +
        'playerhideinmenu 2\nplayerfixcolors 1\n#PLAYER_TYPE_NONE\n' +
        '[misc_multiplayer_goals]\ngoalwonwhengoods 1 500 2 30\ngoalwonwheninhabitants 40 1\ngoalwonbymission\n' +
        'goalwonwhengoods 99 5\ngoalwonwheninhabitants 0 0\n' +
        '[specialItems]\nadd 0 2\nadd 1 3 3\nadd 1 3 999\nadd 1 6 8\nadd 1 7 2\nadd 0 2 5\n' +
        '[allowedthings]\nforbidjob 0 1 8\nallowhouse 1 2 3\nforbidgood 0 1 2\nforbidjob 0 1 36\n' +
        '[misc_weather]\nsetsnowrectangle 10 12 4 6 5000\nsetrainrectangle 0 0 4 4 20000\n' +
        '[misc_startpositions]\nstartposition 0 12 14\n',
    );
    expect(document.lobby).toEqual({
      offers: [
        { seat: 0, allowed: ['human', 'computer'] },
        { seat: 1, allowed: ['computer'] },
      ],
      hidden: [2],
      fixedColours: true,
      unparsed: [{ section: 'multiplayer', key: '#PLAYER_TYPE_NONE', values: [] }],
    });
    expect(document.goals).toEqual([
      {
        kind: 'goods',
        goods: [
          { good: 'wood', amount: 500 },
          { good: 'stone', amount: 30 },
        ],
      },
      { kind: 'inhabitants', count: 40, soldiers: true },
      { kind: 'wonByMission' },
    ]);
    expect(document.start).toEqual({
      papers: [
        { seat: 0, kind: 'placeAny' },
        { seat: 1, kind: 'placeHouse', house: 'home_level_01' },
        { seat: 1, kind: 'learnPermit', job: 'collector' },
        { seat: 1, kind: 'producePermit', good: 'stone' },
      ],
      permissions: [
        { seat: 0, tribe: 'viking', kind: 'job', name: 'collector', allowed: false },
        { seat: 1, tribe: 'frank', kind: 'houseType', name: 'home_level_01', allowed: true },
        { seat: 0, tribe: 'viking', kind: 'good', name: 'stone', allowed: false },
      ],
      weather: [{ weather: 'snow', min: { hx: 4, hy: 6 }, max: { hx: 10, hy: 12 }, density: 5000 }],
    });
    // What the typed form cannot hold keeps its numbers, and a retired trade's id is not rewritten:
    // the permission names no trade the content has, as in the game.
    expect(document.unparsed).toEqual([
      { section: 'misc_multiplayer_goals', key: 'goalwonwhengoods', values: ['99', '5'], at: 3 },
      { section: 'misc_multiplayer_goals', key: 'goalwonwheninhabitants', values: ['0', '0'], at: 3 },
      { section: 'specialitems', key: 'add', values: ['1', '3', '999'], at: 2 },
      // A paper of a kind that names nothing, which carries a parameter all the same.
      { section: 'specialitems', key: 'add', values: ['0', '2', '5'], at: 4 },
      { section: 'allowedthings', key: 'forbidjob', values: ['0', '1', '36'], at: 3 },
      { section: 'misc_weather', key: 'setrainrectangle', values: ['0', '0', '4', '4', '20000'], at: 1 },
      { section: 'misc_startpositions', key: 'startposition', values: ['0', '12', '14'] },
    ]);
  });

  it('lifts a map without a script to an empty script that lists no seat', () => {
    const { document } = liftIni('');
    expect(document).toEqual({
      header: { document: 'script', format: 1, map: 'wyspa' },
      seats: [],
      relations: [],
      relationLocks: [],
      places: [],
      groups: [],
      signals: [],
      tributes: [],
      units: [],
      families: [],
      start: { papers: [], permissions: [], weather: [] },
      folders: [{ id: 'f1', rules: [] }],
      computer: [],
      modules: {},
      unparsed: [],
    });
  });
});
