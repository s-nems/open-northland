import { type CorpusMap, headerOf, smallScope } from './corpus.js';

/**
 * Converted originals as the importer writes them, invented like the rest of the corpus: Cold Fjord
 * holds what only a converted original holds, a siege with every part, a converted page and the
 * original's origin and campaign place; the three others vary its origin and listing.
 */
const SIEGE_SEATS = { target: 0, stronghold: 1, raider: 2 } as const;
const SIEGE_TIMES = { firstLaunch: 600, secondLaunch: 1200, repeat: 900, end: 3600, step: 300, refill: 60 };
const GUARD = { base: 10, perSeatStep: 2, perSeatMax: 20, refillBase: 2, refillStep: 1, refillMax: 6 };
const WAVE_PEOPLE = 4;
const SHIP_PEOPLE = 6;
const END_DEAD_PCT = 60;
const REVEAL_NODES = 5;
const CATAPULT_RESPAWN_SECONDS = 600;
const PORTER_RANGE_NODES = 8;
const CAMPAIGN_PLACE = { campaign: 2, mission: 5 } as const;
const SOURCE_REVISION = 4;
const MUSIC = 3;

/** The seats a siege map lists: the player, the stronghold and the raiders that land on him. */
const siegeSeats = [
  { seat: SIEGE_SEATS.target, control: 'human', tribe: 'fjordfolk', color: 'blue' },
  { seat: SIEGE_SEATS.stronghold, control: 'computer', tribe: 'marshfolk', color: 'red' },
  { seat: SIEGE_SEATS.raider, control: 'computer', tribe: 'marshfolk', color: 'green' },
];
const stronghold = { seat: SIEGE_SEATS.stronghold, houseType: 'keep', at: { hx: 4, hy: 4 }, range: 3 };
const guard = {
  base: GUARD.base,
  perSeatStep: GUARD.perSeatStep,
  stepSeconds: SIEGE_TIMES.step,
  perSeatMax: GUARD.perSeatMax,
  refill: {
    everySeconds: SIEGE_TIMES.refill,
    basePeople: GUARD.refillBase,
    stepPeople: GUARD.refillStep,
    stepSeconds: SIEGE_TIMES.step,
    maxPeople: GUARD.refillMax,
  },
};
const target = { seat: SIEGE_SEATS.target, raider: SIEGE_SEATS.raider, at: { hx: 2, hy: 2 } };

const COLD_FJORD = 'cold_fjord';
const coldHeader = headerOf(COLD_FJORD);
const coldFjord: CorpusMap = {
  id: COLD_FJORD,
  meta: {
    header: coldHeader('meta'),
    identity: { revision: 1 },
    title: { pol: 'Zimny fiord' },
    language: 'pol',
    origin: {
      kind: 'original',
      folder: 'cold fjord',
      game: 'northland',
      copyOf: { map: 'old_fjord', revision: SOURCE_REVISION },
    },
    listing: { types: ['campaign'], music: MUSIC, campaignMission: CAMPAIGN_PLACE },
    subMaps: [],
    assets: [],
  },
  main: {
    ...smallScope(coldHeader, undefined, {
      seats: siegeSeats,
      modules: {
        siege: {
          stronghold,
          tribe: 'marshfolk',
          jobMix: [
            { job: 'warden', weight: 2 },
            { job: 'porter', weight: 1 },
          ],
          attacks: {
            launches: [
              {
                landPeople: WAVE_PEOPLE,
                ships: 1,
                atSeconds: SIEGE_TIMES.firstLaunch,
                notice: { title: 't1', description: 't2' },
              },
              { landPeople: WAVE_PEOPLE, ships: 0, atSeconds: SIEGE_TIMES.secondLaunch },
            ],
            repeat: { everySeconds: SIEGE_TIMES.repeat, waves: [{ landPeople: WAVE_PEOPLE, ships: 1 }] },
            endDeadPct: END_DEAD_PCT,
            endAfterSeconds: SIEGE_TIMES.end,
            targets: [{ ...target, landings: [{ spawn: { hx: 0, hy: 6 }, at: { hx: 2, hy: 4 } }] }],
            notice: { title: 't3' },
          },
          guard,
          landings: {
            vehicleType: 'skiff',
            peoplePerShip: SHIP_PEOPLE,
            notice: { title: 't4' },
            revealNodes: REVEAL_NODES,
          },
          catapults: { respawnSeconds: CATAPULT_RESPAWN_SECONDS },
          builders: { count: 2 },
          porters: { count: 3, vehicleType: 'barrow', at: { hx: 6, hy: 6 }, rangeNodes: PORTER_RANGE_NODES },
          towerGarrison: { posts: [{ job: 'warden', count: 2 }] },
        },
      },
    }),
    texts: {
      header: coldHeader('texts'),
      texts: {
        t1: { pol: 'Łodzie na horyzoncie.' },
        t2: { pol: 'Bagienni płyną do brzegu.' },
        t3: { pol: 'Atak!' },
        t4: { pol: 'Lądują.' },
      },
    },
    briefing: {
      header: coldHeader('briefing'),
      pages: [
        {
          id: 'pg3',
          label: 'Strona 3',
          converted: {
            pol: [
              { kind: 'paragraph', style: 'body', words: 'Fiord zamarza.' },
              { kind: 'views', views: [{ kind: 'node', hx: 1, hy: 1 }] },
            ],
          },
        },
      ],
    },
  },
  subMaps: new Map(),
  assets: [],
};

/** A converted original that differs from Cold Fjord in `origin`, `listing`, how much of a siege it
 *  holds and the `script` fields it adds. */
function plainOriginal(
  id: string,
  origin: object,
  listing: object,
  siege: 'none' | 'plain' | 'landings',
  script: Readonly<Record<string, unknown>> = {},
): CorpusMap {
  const header = headerOf(id);
  return {
    id,
    meta: {
      header: header('meta'),
      identity: { revision: 1 },
      title: { pol: id },
      language: 'pol',
      origin: { kind: 'original', ...origin },
      listing,
      subMaps: [],
      assets: [],
    },
    main: smallScope(header, undefined, {
      ...script,
      seats: siegeSeats,
      modules:
        siege !== 'none'
          ? {
              siege: {
                stronghold,
                tribe: 'marshfolk',
                jobMix: [{ job: 'warden', weight: 1 }],
                attacks: {
                  launches: [{ landPeople: WAVE_PEOPLE, ships: 0, atSeconds: SIEGE_TIMES.firstLaunch }],
                  repeat: {
                    everySeconds: SIEGE_TIMES.repeat,
                    waves: [{ landPeople: WAVE_PEOPLE, ships: 0 }],
                  },
                  endDeadPct: END_DEAD_PCT,
                  endAfterSeconds: SIEGE_TIMES.end,
                  targets: [target],
                },
                guard,
                ...(siege === 'landings'
                  ? { landings: { vehicleType: 'skiff', peoplePerShip: SHIP_PEOPLE } }
                  : {}),
              },
            }
          : {},
    }),
    subMaps: new Map(),
    assets: [],
  };
}

export const ORIGINALS: readonly CorpusMap[] = [
  coldFjord,
  plainOriginal('pale_fjord', { game: 'asgard' }, { types: ['singlePlayer'] }, 'landings'),
  plainOriginal('wonder_fjord', { game: 'wonder' }, { types: ['demo'] }, 'plain'),
  plainOriginal('bare_fjord', {}, { types: ['multiplayer'] }, 'none', {
    lobby: { offers: [{ seat: SIEGE_SEATS.target, allowed: ['human'] }] },
  }),
];
