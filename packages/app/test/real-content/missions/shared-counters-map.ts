import type { ContentIr } from '@open-northland/content/ir/rows';
import { blankMap, blankScope } from '@open-northland/editor/terrain';
import { type MapDocuments, MetaDocument, ScriptDocument, TextsDocument } from '@open-northland/map-format';
import { groundRulesOf } from '../../../../editor-ui/src/view/scene.js';

export const CAVE = 's1';
const SIDE = 64;
const GROUND = 'meadow green';
const MADE = { release: 'dev', at: '2026-12-16T10:00:00Z' };

/** People standing at the entrance of the cave, and beside it. */
export const PEOPLE_AT_ENTRANCE = 4;
const PEOPLE_AWAY = 2;
/** The guards the player may pick before the game, the first one the map's own. */
export const GUARDS = { few: 1, many: 5 } as const;
/** What the party brings back from the cave, by the area it goes to: the value of the reward counter. */
export const REWARD = { swords: 1, bows: 2 } as const;
export const REWARD_MEN = 3;
/** The counters every map shares, and the main map's own. */
export const COUNTER = { guards: 'sc1', people: 'sc2', reward: 'sc3' } as const;

const at = (kind: 'point' | 'area', id: string, hx: number, hy: number, range?: number) =>
  ({ id, kind, hx, hy, ...(range === undefined ? {} : { range }) }) as const;
const people = (count: number, from: number, hx: number, hy: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `u${from + index}`,
    kind: 'person',
    hx: hx + index * 2,
    hy,
    seat: 0,
    profession: 'civilian',
    behavior: ['needsFrozen'],
  }));
const rule = (id: string, label: string, conditions: readonly object[], actions: readonly object[]) => ({
  id,
  label,
  active: true,
  require: 'all',
  conditions,
  actions,
});
const start = { kind: 'timePassed', seconds: 1 };
const spawn = (seat: number, figure: object, point: string, into: string, count: unknown) => ({
  kind: 'spawnPeople',
  seat,
  figure,
  point,
  into,
  behavior: ['needsFrozen'],
  count,
});
const counter = (id: string) => ({ kind: 'counter', counter: id });
const soldier = (weapon: string) => ({ profession: 'soldier', weapon });
const seats = [
  { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
  { seat: 1, control: 'computer', tribe: 'viking', color: 'red' },
];

/**
 * A map of two rooms that tell each other three things: how many guards wait in the cave, picked before
 * the game; how many people went in, counted at its entrance; and which of two rewards they chose there.
 */
export function sharedCountersMap(ir: ContentIr, map: string): MapDocuments {
  const rules = groundRulesOf(ir);
  const size = { width: SIDE, height: SIDE };
  const made = blankMap(size, GROUND, rules, {
    stamp: { id: map, made: MADE, pack: '0'.repeat(64), title: { pol: 'Wyprawa do jaskini' } },
    language: 'pol',
    kind: 'scenario',
  } as Parameters<typeof blankMap>[3]);
  const cave = blankScope({ map: made.meta.header.map, subMap: CAVE }, size, GROUND, rules);
  const main = ScriptDocument.parse({
    ...made.main.script,
    seats,
    places: [at('area', 'a1', 30, 30, 8), at('point', 'p1', 40, 44)],
    groups: [{ id: 'gp1', kind: 'people', label: 'Nagroda' }],
    sharedCounters: [
      {
        id: COUNTER.guards,
        label: 'Straż',
        start: GUARDS.few,
        option: {
          title: 't1',
          choices: [
            { value: GUARDS.few, title: 't2' },
            { value: GUARDS.many, title: 't3' },
          ],
        },
      },
      { id: COUNTER.people, label: 'Uczestnicy', start: 0 },
      {
        id: COUNTER.reward,
        label: 'Nagroda',
        start: 0,
        values: [
          { value: REWARD.swords, label: 'miecze' },
          { value: REWARD.bows, label: 'łuki' },
        ],
      },
    ],
    folders: [
      {
        id: 'f1',
        rules: [
          rule(
            'r1',
            'Wejście do jaskini',
            [{ kind: 'timePassed', seconds: 5 }],
            [
              {
                kind: 'showInfoCounter',
                seat: 0,
                infoLine: 1,
                text: 't6',
                counter: COUNTER.people,
                secondNumber: 0,
              },
              {
                kind: 'setCounter',
                counter: COUNTER.people,
                value: { kind: 'people', seat: 0, area: 'a1' },
              },
              { kind: 'travelToMap', map: CAVE },
            ],
          ),
          ...(
            [
              ['r2', 'Nagroda: miecze', REWARD.swords, 'sword_short'],
              ['r3', 'Nagroda: łuki', REWARD.bows, 'bow_short'],
            ] as const
          ).map(([id, label, value, weapon]) =>
            rule(
              id,
              label,
              [{ kind: 'counterIs', counter: COUNTER.reward, comparison: 'equal', value }],
              [spawn(0, soldier(weapon), 'p1', 'gp1', REWARD_MEN)],
            ),
          ),
        ],
      },
    ],
    units: [...people(PEOPLE_AT_ENTRANCE, 1, 28, 30), ...people(PEOPLE_AWAY, 10, 60, 60)],
  });
  const inside = ScriptDocument.parse({
    ...cave.script,
    seats,
    places: [
      at('point', 'p1', 40, 40),
      at('point', 'p2', 40, 20),
      at('area', 'a1', 20, 40, 5),
      at('area', 'a2', 60, 40, 5),
      { ...at('area', 'a3', 0, 0, 6), follows: 'gp1' },
    ],
    groups: [
      { id: 'gp1', kind: 'people', label: 'Wyprawa' },
      { id: 'gp2', kind: 'people', label: 'Straż' },
    ],
    folders: [
      {
        id: 'f1',
        rules: [
          rule(
            'r1',
            'Wchodzą',
            [start],
            [
              spawn(0, { profession: 'civilian' }, 'p1', 'gp1', counter(COUNTER.people)),
              spawn(1, soldier('sword_short'), 'p2', 'gp2', counter(COUNTER.guards)),
              {
                kind: 'showInfoPersonCountInArea',
                seat: 0,
                infoLine: 1,
                text: 't1',
                area: 'a3',
                secondNumber: 0,
              },
            ],
          ),
          ...(
            [
              ['r2', 'Wybrali miecze', 'a1', REWARD.swords],
              ['r3', 'Wybrali łuki', 'a2', REWARD.bows],
            ] as const
          ).map(([id, label, area, value]) =>
            rule(
              id,
              label,
              [{ kind: 'seatInArea', seat: 0, area }],
              [{ kind: 'setCounter', counter: COUNTER.reward, value }, { kind: 'returnToMainMap' }],
            ),
          ),
        ],
      },
    ],
  });
  return {
    ...made,
    meta: MetaDocument.parse({ ...made.meta, subMaps: [{ id: CAVE, title: { pol: 'Jaskinia' } }] }),
    main: {
      ...made.main,
      script: main,
      texts: TextsDocument.parse({
        ...made.main.texts,
        texts: {
          t1: { pol: 'Straż w jaskini', eng: 'Guards in the cave' },
          t2: { pol: 'jeden strażnik', eng: 'one guard' },
          t3: { pol: 'pięciu strażników', eng: 'five guards' },
          t6: { pol: 'W jaskini było: %d', eng: 'Went into the cave: %d' },
        },
      }),
    },
    subMaps: new Map([
      [
        CAVE,
        {
          ...cave,
          script: inside,
          texts: TextsDocument.parse({ ...cave.texts, texts: { t1: { pol: 'Przy grupie stoi: %d' } } }),
        },
      ],
    ]),
  } as MapDocuments;
}
