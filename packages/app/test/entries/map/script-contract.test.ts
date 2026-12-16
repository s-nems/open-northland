import type { ContentIr } from '@open-northland/content/ir/rows';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { lowerScript, type ScriptDocument } from '@open-northland/map-format';
import { buildMapWorld } from '@open-northland/world/game/world/map-world';
import { mapScriptWorld } from '@open-northland/world/game/world/mission-script';
import { describe, expect, it } from 'vitest';
import { scriptDocument } from '../../../../content/test/support/catalog-maps.js';
import { meadowMap } from '../../../../content/test/support/world-maps.js';
import { AUTHORED_ROWS } from '../../../../world/test/support/authored-entities.js';

/**
 * The script semantics MAP-FORMAT.md promises ("Rule semantics", "How a match ends"), each played
 * from a stored script document through the world build the game runs. Clauses the mission engine's
 * own tests already prove on the decoded program are not repeated here.
 */

const IR = AUTHORED_ROWS as ContentIr;
const MAP_CELLS = 12;
const SESSION = {
  seed: 7,
  content: {},
  machineSeats: [],
  assistantSeats: [],
  ...NO_RULE_OVERRIDES,
  missions: true,
} as const;

/** The rule clock of the second pass; every later pass comes as many ticks after the one before. */
const PASS = 36;
/** A time no test waits out. */
const NEVER_SECONDS = 999;
/** The mission numbers of the people groups the cases name. */
const FILLED = 200;
const NOBODY = 201;
const CLOSED_SEAT_WAVE = 202;
const OPEN_SEAT_WAVE = 203;
const FILLED_GROUP = `gp${FILLED}`;
const NOBODY_GROUP = `gp${NOBODY}`;
const CLOSED_SEAT_GROUP = `gp${CLOSED_SEAT_WAVE}`;
const OPEN_SEAT_GROUP = `gp${OPEN_SEAT_WAVE}`;
const CLOSED_SEAT = 2;
const OPEN_SEAT = 1;

type Fields = Readonly<Record<string, unknown>>;

/** A rule that needs every condition, on at the start holding `fields` over that, or off with `off`. */
const rule = (id: string, fields: Fields | 'off' = {}) => ({
  id,
  ...(fields === 'off' ? {} : { active: true }),
  require: 'all',
  conditions: [],
  actions: [],
  ...(fields === 'off' ? {} : fields),
});

const SEATS = [
  { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
  { seat: OPEN_SEAT, control: 'human', tribe: 'viking', color: 'red' },
] as const satisfies ScriptDocument['seats'];
const LOBBY = {
  offers: SEATS.map(({ seat }) => ({ seat, allowed: ['human', 'computer'] })),
};
const ROW_NODE = 4;
const person = (id: string, seat: number, hx: number, group?: string) => ({
  id,
  kind: 'person',
  hx,
  hy: ROW_NODE,
  seat,
  profession: 'builder',
  ...(group === undefined ? {} : { group }),
});

function stored(fields: Fields): ScriptDocument {
  return scriptDocument('contract', { seats: SEATS, ...fields });
}

/** `document` played as the game plays it, with its rules' firings read in the rule clock, which
 *  reads 1 on the first tick after the world build. */
function play(document: ScriptDocument, ir: ContentIr = IR) {
  const { script, entities } = lowerScript(document, ir);
  const { sim } = buildMapWorld({
    ...SESSION,
    map: meadowMap(MAP_CELLS, MAP_CELLS),
    ir,
    entities,
    playerRoster: script.players,
    script: mapScriptWorld(script, ir),
  });
  const loadTick = sim.tick + 1;
  const ids: readonly string[] = document.folders.flatMap((folder) => folder.rules.map((each) => each.id));
  const status = (id: string) => {
    const found = sim.missionStatus()[ids.indexOf(id)];
    if (found === undefined) throw new Error(`no rule ${id}`);
    return found;
  };
  const clockOf = (tick: number | undefined) => (tick === undefined ? undefined : tick - loadTick + 1);
  return {
    sim,
    /** Steps until the rule clock reads `clock`. */
    runTo: (clock: number) => sim.run(loadTick + clock - 1 - sim.tick),
    firedAt: (id: string) => clockOf(status(id).firstFiredTick),
    lastFiredAt: (id: string) => clockOf(status(id).lastFiredTick),
    fireCount: (id: string) => status(id).fireCount,
  };
}

describe('the rule semantics a map document relies on', () => {
  it('runs the folders as one list, so a rule switched on by a later rule waits a pass', () => {
    const run = play(
      stored({
        folders: [
          { id: 'f1', rules: [rule('r1', 'off')] },
          {
            id: 'f2',
            rules: [
              rule('r2', {
                actions: [
                  { kind: 'switchOnRule', rule: 'r1' },
                  { kind: 'switchOnRule', rule: 'r3' },
                ],
              }),
              rule('r3', 'off'),
            ],
          },
        ],
      }),
    );
    run.runTo(PASS);
    expect([run.firedAt('r2'), run.firedAt('r3'), run.firedAt('r1')]).toEqual([1, 1, PASS]);
  });

  it('switches a firing rule off before its actions and repeats it as its last step, counting time anew', () => {
    const SIX_SECONDS = 6;
    const run = play(
      stored({
        folders: [
          {
            id: 'f1',
            rules: [
              // Its own action switches it off; the repeat after it switches it on again.
              rule('r1', {
                repeat: true,
                conditions: [{ kind: 'timePassed', seconds: SIX_SECONDS }],
                actions: [{ kind: 'switchOffRule', rule: 'r1' }],
              }),
              rule('r2'),
            ],
          },
        ],
      }),
    );
    // Six seconds from activation 1 are clock 73, met by the pass at 108; repeated there, counted
    // from 108, the next six are met by the pass at 180, and the run stops before 252.
    const [first, second, stop] = [3, 5, 6].map((passes) => passes * PASS);
    run.runTo(stop ?? 0);
    expect([run.firedAt('r1'), run.lastFiredAt('r1'), run.fireCount('r1')]).toEqual([first, second, 2]);
    expect(run.fireCount('r2')).toBe(1);
  });

  it('judges every condition on every visit, even after the verdict is decided, and remembers none', () => {
    const run = play(
      stored({
        units: [person('u1', 0, ROW_NODE)],
        groups: [{ id: FILLED_GROUP, kind: 'people' }],
        folders: [
          {
            id: 'f1',
            rules: [
              // Never fires, yet its count still puts the builder into the filled group.
              rule('r1', {
                conditions: [
                  { kind: 'timePassed', seconds: NEVER_SECONDS },
                  {
                    kind: 'personCount',
                    seat: 0,
                    identity: { profession: 'builder' },
                    count: 1,
                    into: FILLED_GROUP,
                  },
                ],
              }),
              // Held while r3 is on; r4 switches r3 off after it, so it fires on the next pass.
              rule('r2', { require: 'none', conditions: [{ kind: 'ruleActive', rule: 'r3' }] }),
              rule('r3', { conditions: [{ kind: 'timePassed', seconds: NEVER_SECONDS }] }),
              rule('r4', { actions: [{ kind: 'switchOffRule', rule: 'r3' }] }),
            ],
          },
        ],
      }),
    );
    run.runTo(1);
    expect(run.sim.missionHuman(FILLED)).not.toBeNull();
    expect(run.fireCount('r1')).toBe(0);
    run.runTo(PASS);
    expect(run.firedAt('r2')).toBe(PASS);
  });

  it('ends a pass after the rule that plays a briefing, whose remaining actions still run', () => {
    const run = play(
      stored({
        folders: [
          {
            id: 'f1',
            rules: [
              rule('r1', {
                actions: [
                  { kind: 'showPage', page: 'pg1', current: false },
                  { kind: 'switchOnRule', rule: 'r3' },
                ],
              }),
              rule('r2'),
              rule('r3', 'off'),
            ],
          },
        ],
      }),
    );
    run.runTo(PASS);
    expect([run.firedAt('r1'), run.firedAt('r2'), run.firedAt('r3')]).toEqual([1, PASS, PASS]);
  });

  it('reads groups and seats as they stand when a line runs', () => {
    const wave = (player: number, people: string) => ({
      kind: 'spawnPeople',
      seat: player,
      figure: { profession: 'builder' },
      point: 'p1',
      into: people,
      behavior: [],
      count: 1,
    });
    const run = play(
      stored({
        seats: [...SEATS, { seat: CLOSED_SEAT, control: 'none', tribe: 'viking', color: 'green' }],
        places: [{ id: 'p1', kind: 'point', hx: 4 * ROW_NODE, hy: 2 * ROW_NODE }],
        units: [
          person('u1', 0, ROW_NODE, FILLED_GROUP),
          person('u2', 0, 2 * ROW_NODE),
          person('u3', OPEN_SEAT, 3 * ROW_NODE),
        ],
        groups: [
          { id: FILLED_GROUP, kind: 'people' },
          { id: NOBODY_GROUP, kind: 'people' },
          { id: CLOSED_SEAT_GROUP, kind: 'people' },
          { id: OPEN_SEAT_GROUP, kind: 'people' },
        ],
        folders: [
          {
            id: 'f1',
            rules: [
              // Nobody was ever put in its group, so nobody of it is alive.
              rule('r1', { conditions: [{ kind: 'groupGone', group: NOBODY_GROUP }] }),
              rule('r2', { conditions: [{ kind: 'groupGone', group: FILLED_GROUP }] }),
              // The people of both seats without a group go; a wave for the closed seat places nobody.
              rule('r3', {
                actions: [
                  { kind: 'removeGroup', group: 'untaggedPeople' },
                  wave(CLOSED_SEAT, CLOSED_SEAT_GROUP),
                  wave(OPEN_SEAT, OPEN_SEAT_GROUP),
                ],
              }),
            ],
          },
        ],
      }),
    );
    run.runTo(1);
    expect([run.fireCount('r1'), run.fireCount('r2')]).toEqual([1, 0]);
    const placed = [CLOSED_SEAT_WAVE, OPEN_SEAT_WAVE].map((group) => run.sim.missionHuman(group) !== null);
    expect(placed).toEqual([false, true]);
  });
});

describe('the meaning a condition keeps', () => {
  it('finds the construction sign on exactly its point, as the rules that lay objects leave it', () => {
    const SIGN = 'player10 construction sign';
    const FLAG = 'player10 soldier 01';
    // Met from clock 25, so by the second pass.
    const TWO_SECONDS = 2;
    const graphics = [SIGN, FLAG].map((editName, index) => ({ index, editName, logicType: 1 }));
    const sign = (point: string) => ({ kind: 'constructionSignAtPoint', point });
    const place = (point: string, object: string) => ({
      kind: 'placeObject',
      point,
      object,
      size: 1,
      force: true,
    });
    const run = play(
      stored({
        places: [
          { id: 'p1', kind: 'point', hx: 3 * ROW_NODE, hy: 3 * ROW_NODE },
          { id: 'p2', kind: 'point', hx: 3 * ROW_NODE + 2, hy: 3 * ROW_NODE },
        ],
        folders: [
          {
            id: 'f1',
            rules: [
              rule('r1', { actions: [place('p1', SIGN)] }),
              rule('r2', { conditions: [sign('p1')] }),
              rule('r3', { conditions: [sign('p2')] }),
              // The flag replaces the sign on the second pass, before r5 is judged.
              rule('r4', {
                conditions: [{ kind: 'timePassed', seconds: TWO_SECONDS }],
                actions: [place('p1', FLAG)],
              }),
              rule('r5', { require: 'none', conditions: [sign('p1')] }),
            ],
          },
        ],
      }),
      { ...IR, landscapeGfx: graphics },
    );
    run.runTo(PASS);
    expect([run.firedAt('r2'), run.firedAt('r3'), run.firedAt('r5')]).toEqual([1, undefined, PASS]);
  });
});

describe('how a match ends', () => {
  const WON = { kind: 'winMatch', seat: 0 };
  /** The match end of a map with `fields`, one with a lobby table listed for multiplayer. */
  const ending = (fields: Fields) => {
    const multiplayer = 'lobby' in fields;
    const world = mapScriptWorld(lowerScript(stored(fields), IR, { multiplayer }).script, IR);
    return { victory: world.victory, goals: world.goals?.map((goal) => goal.kind) };
  };
  const ruled = (actions: readonly Fields[], fields: Fields = {}) => ({
    folders: [{ id: 'f1', rules: [rule('r1', { actions, ...fields })] }],
  });

  it('lets the last seat or team standing win a lobby map that nothing else can end', () => {
    expect(ending({ lobby: LOBBY })).toEqual({ victory: 'goals', goals: ['lastStanding'] });
    expect(ending({ lobby: LOBBY, victory: [{ kind: 'wonByRule' }] })).toEqual({
      victory: 'goals',
      goals: ['wonByMission', 'lastStanding'],
    });
    // A rule the game skips declares nothing.
    expect(ending({ lobby: LOBBY, ...ruled([WON], { skip: true }) }).goals).toEqual(['lastStanding']);
  });

  it('leaves a lobby map to its rules and counting rows where they can end it', () => {
    expect(ending({ lobby: LOBBY, ...ruled([WON]) })).toEqual({ victory: 'goals', goals: ['wonByMission'] });
    const counted = { kind: 'inhabitants', count: 50 };
    expect(ending({ lobby: LOBBY, victory: [counted] }).goals).toEqual(['inhabitants']);
  });

  it('plays a map without a lobby table by its rules, its goal rows unread', () => {
    const victory = [{ kind: 'wonByRule' as const }];
    expect(ending({ victory, ...ruled([WON]) })).toEqual({ victory: 'script', goals: undefined });
    expect(ending({ victory })).toEqual({ victory: undefined, goals: undefined });
  });
});
