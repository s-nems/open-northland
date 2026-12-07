import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { liftIni } from '../support/script.js';

const ROSTER =
  '[playerdata]\n' +
  'player 0 #PLAYER_TYPE_HUMAN #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_BLUE\n' +
  'player 1 #PLAYER_TYPE_AI #TRIBE_TYPE_HUMAN_FRANK #PLAYER_COLOR_ID_RED\n' +
  'player 2 #PLAYER_TYPE_NONE #TRIBE_TYPE_HUMAN_VIKING #PLAYER_COLOR_ID_GREEN\n';

describe('roster', () => {
  it('lifts the seats with their names and flags, the relations and the flags of a pair', () => {
    const lifted = liftIni(
      `${ROSTER}diplomacy 0 1 #DIPLOMACY_STATE_ENEMY\ndiplomacy 0 1 #DIPLOMACY_STATE_FRIEND\n` +
        'diplomacy 1 0 #DIPLOMACY_STATE_FRIEND\ndiplomacy 1 1 #DIPLOMACY_STATE_FRIEND\n' +
        'diplomacy 4 20 #DIPLOMACY_STATE_ENEMY\nnoseenfirstmessage 1 0\n' +
        '[playermisc]\nnametribe 0 50\nnametribe 0 51\nnametribeshort 0 60\nnametribe 9 70\n' +
        'playerneverdies 1 0\nplayerneverdies 7\nplayerhideinmenu 2\nrelationhide 1 0\nrelationhide 0 1\n' +
        'relationnotchangeable 2 2\nrelationnotchangeable 0 2\nrelationhidedetails 1 2\n' +
        'noseenfirstmessage 0 1\nsomething 1 2\n',
    );
    expect(lifted.document.seats).toEqual([
      { seat: 0, control: 'human', tribe: 'viking', color: 'blue', name: 't50', shortName: 't60' },
      // Of the seats a `playerneverdies` line lists the game reads the first.
      { seat: 1, control: 'computer', tribe: 'frank', color: 'red', neverDies: true },
      { seat: 2, control: 'none', tribe: 'viking', color: 'green' },
    ]);
    // A pair written again takes the later stance; a flag holds its pair once, the lower seat first.
    expect(lifted.document.relations).toEqual([
      { from: 0, to: 1, stance: 'friend' },
      { from: 1, to: 0, stance: 'friend' },
    ]);
    expect(lifted.document.relationFlags).toEqual([
      { kind: 'locked', a: 0, b: 2 },
      { kind: 'hidden', a: 0, b: 1 },
      { kind: 'detailsHidden', a: 1, b: 2 },
      { kind: 'firstMeetingSilent', a: 0, b: 1 },
    ]);
    expect([...lifted.texts].sort()).toEqual(['t50', 't60']);
    // Nothing is kept as text: each row the game does nothing with is counted by its reason.
    expect(lifted.report.dropped).toEqual({
      repeatedRow: 4,
      nameOfUnlistedSeat: 1,
      flagOfUnlistedSeat: 1,
      // A stance and a lock of seat 2 with itself.
      pairOfOneSeat: 2,
      // The stance toward player 20.
      relationOfNoSeat: 1,
      // `playerhideinmenu` under `[playermisc]` and a key no reader knows.
      undecodedLine: 2,
    });
    expect(lifted.report.lost).toEqual({});
  });

  it('lifts the lobby table, the victory table and what a seat starts with', () => {
    const { document, report } = liftIni(
      `${ROSTER}[multiplayer]\nplayeroption 0 #PLAYER_TYPE_HUMAN #PLAYER_TYPE_AI\nplayeroption 1 #PLAYER_TYPE_AI\n` +
        'playeroption 17 #PLAYER_TYPE_AI\nplayerhideinmenu 2\nplayerfixcolors 1\n#PLAYER_TYPE_NONE\n' +
        '[misc_multiplayer_goals]\ngoalwonwhengoods 1 500 2 30\ngoalwonwheninhabitants 40 1\n' +
        'goalwonwheninhabitants 20 0\ngoalwonbymission\ngoallostbymission\n' +
        'goalwonwhengoods 99 5\ngoalwonwheninhabitants 0 0\ngoalwonwhengoods\n' +
        '[specialItems]\nadd 0 2\nadd 1 3 3\nadd 1 3 999\nadd 1 6 8\nadd 1 7 2\nadd 0 2 5\nadd 16 2\n' +
        '[allowedthings]\nforbidjob 0 1 8\nallowhouse 1 2 3\nforbidhouse 1 2 3\nforbidgood 0 1 2\nforbidjob 0 1 36\n' +
        '[misc_weather]\nsetsnowrectangle 10 12 4 6 5000\nsetrainrectangle 0 0 4 4 20000\n' +
        '[misc_startpositions]\nstartposition 0 12 14\n',
    );
    expect(document.lobby).toEqual({
      offers: [
        { seat: 0, allowed: ['human', 'computer'] },
        { seat: 1, allowed: ['computer'] },
      ],
      hidden: [2],
      fixedColors: true,
    });
    expect(document.victory).toEqual([
      {
        kind: 'goods',
        goods: [
          { good: 'wood', amount: 500 },
          { good: 'stone', amount: 30 },
        ],
      },
      { kind: 'inhabitants', count: 40, soldiers: true },
      { kind: 'inhabitants', count: 20 },
      { kind: 'wonByRule' },
      { kind: 'lostByRule' },
    ]);
    expect(document.start).toEqual({
      papers: [
        { seat: 0, kind: 'placeAny' },
        { seat: 1, kind: 'placeHouse', houseType: 'home_level_01' },
        { seat: 1, kind: 'learnPermit', profession: 'collector' },
        { seat: 1, kind: 'producePermit', good: 'stone' },
      ],
      bans: [
        // A ban names its tribe only where that is not its seat's own.
        { seat: 0, kind: 'profession', profession: 'collector' },
        { seat: 1, kind: 'houseType', houseType: 'home_level_01' },
        { seat: 0, kind: 'good', good: 'stone' },
      ],
      weather: [{ kind: 'snow', min: { hx: 4, hy: 6 }, max: { hx: 10, hy: 12 }, density: 5000 }],
    });
    expect(report.lost).toEqual({
      // A lobby row and a paper of a seat past 15.
      seatPastSeats: 2,
      // A victory good and a paper's house type the content lacks.
      nameWithoutRecord: 2,
      // A count of no inhabitants, a parameter on a paper that names nothing, a density past full.
      valueOutOfRange: 3,
      allowRow: 1,
      // A goods row naming no goods.
      goalOfNoGoods: 1,
    });
    expect(report.dropped).toEqual({
      // The lobby's continuation line and the start position.
      undecodedLine: 2,
      // A ban of a trade the content lacks, which nothing can be asked for.
      banOfNothing: 1,
    });
  });

  it('reads a name and a flag line by its first tokens, as the game passes over what follows', () => {
    const { document, report } = liftIni(
      `${ROSTER}[playermisc]\nnametribe 0 50 extra\nplayerneverdies 1 x\nplayerneverdies x 1\n`,
    );
    expect(document.seats[0]).toMatchObject({ seat: 0, name: 't50' });
    expect(document.seats[1]).toMatchObject({ seat: 1, neverDies: true });
    expect(report.dropped).toEqual({ undecodedLine: 1 });
  });

  it('reads name and flag lines in any key case, as catalogue maps write them', () => {
    const { document } = liftIni(`${ROSTER}[playermisc]\nNameTribe 0 50\nPlayerNeverDies 1\n`);
    expect(document.seats[0]).toMatchObject({ seat: 0, name: 't50' });
    expect(document.seats[1]).toMatchObject({ seat: 1, neverDies: true });
  });

  it('counts a flag of a pair with a player that is no seat as it counts such a relation', () => {
    const { document, report } = liftIni(`${ROSTER}[playermisc]\nrelationhide 0 20\n`);
    expect(document.relationFlags).toEqual([]);
    expect(report.dropped).toEqual({ relationOfNoSeat: 1 });
    expect(report.lost).toEqual({});
  });

  it('loses the ban of a trade the content has under a slug another trade takes', () => {
    const { document, report } = liftIni(
      `${ROSTER}[allowedthings]\nforbidjob 0 #TRIBE_TYPE_HUMAN_VIKING 51\nforbidjob 0 #TRIBE_TYPE_HUMAN_VIKING 99\n`,
    );
    expect(document.start.bans).toEqual([]);
    // The game still bans trade 51, so the author hears of it; trade 99 is no trade at all.
    expect(report.lost).toEqual({ nameUnfaithful: 1 });
    expect(report.dropped).toEqual({ banOfNothing: 1 });
  });

  it('stores the bans of every soldier job of a tribe as one of the soldier, and loses some of them', () => {
    const { document, report } = liftIni(
      `${ROSTER}[allowedthings]\nforbidjob 0 1 30\nforbidgood 0 1 2\nforbidjob 0 1 31\nforbidjob 0 1 33\n` +
        'forbidjob 1 2 30\nforbidjob 1 2 33\nforbidjob 1 1 42\nforbidjob 0 1 60\n' +
        '[specialItems]\nadd 0 6 33\nadd 0 6 60\n',
    );
    expect(document.start.bans).toEqual([
      // The one row stands where the first of its bans stood.
      { seat: 0, kind: 'profession', profession: 'soldier' },
      { seat: 0, kind: 'good', good: 'stone' },
      { seat: 1, tribe: 'viking', kind: 'profession', profession: 'hero', hero: 'bjarni' },
    ]);
    // A paper names a soldier's class by his weapon.
    expect(document.start.papers).toEqual([
      { seat: 0, kind: 'learnPermit', profession: 'soldier', weapon: 'sword_short' },
    ]);
    // Two of the frank's three soldier jobs, and a ban and a paper of a cart's crew, which is no person.
    expect(report.lost).toEqual({ partialSoldierBan: 2, figureNotPlayed: 2 });
  });

  it('lifts a table without hidden seats or fixed colors to one without the fields', () => {
    const { document } = liftIni(`${ROSTER}[multiplayer]\nplayeroption 0 #PLAYER_TYPE_HUMAN\n`);
    expect(document.lobby).toEqual({ offers: [{ seat: 0, allowed: ['human'] }] });
  });

  it('lifts a map without a script to an empty script that lists no seat', () => {
    const { document } = liftIni('');
    expect(document).toEqual({
      header: { document: 'script', format: MAP_FORMAT_VERSION, map: 'wyspa' },
      seats: [],
      victory: [],
      relations: [],
      relationFlags: [],
      start: { papers: [], bans: [], weather: [] },
      places: [],
      groups: [],
      signals: [],
      tributes: [],
      folders: [{ id: 'f1', rules: [] }],
      computer: [],
      modules: {},
      units: [],
      families: [],
    });
  });
});
