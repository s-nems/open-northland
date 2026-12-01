import { ASSET_MAX_BYTES, MAX_MAP_ASSET_BYTES } from '../../../src/map-format/assets.js';
import type { SubMapDocumentKind } from '../../../src/map-format/files.js';
import { SUB_MAP_CAMPAIGN_ID } from '../../../src/map-format/ids.js';
import { bitOfName, MASK_BITS, PERSON_TRAITS } from '../../../src/map-format/masks.js';
import { MAX_LAUNCH_MEN } from '../../../src/map-format/module-limits.js';

type Json = Record<string, unknown>;

/**
 * A document of a corpus map edited at the boundary of one check a JSON Schema cannot state, and what
 * the reader must make of it: accept it, or refuse it with a message. `check` names the check by its
 * message, or a check without a message of its own by the place the coverage walk first meets it.
 */
export interface CheckSample {
  readonly check: string;
  readonly map: string;
  readonly document: SubMapDocumentKind | 'meta';
  readonly edit: (document: Json) => void;
  readonly refusedWith: string | null;
}

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The object at `path` of `document`, keys and list indexes in turn. */
function at(document: Json, ...path: readonly (string | number)[]): Json {
  let node: unknown = document;
  for (const step of path)
    node = Array.isArray(node) ? node[Number(step)] : isJson(node) ? node[step] : undefined;
  if (!isJson(node)) throw new Error(`no object at ${path.join('.')}`);
  return node;
}

const FROST_BAY = '3f6b2c1d-8e4a-4b7f-9c2d-5a1e7f3b9d40';
const EVERY_KIND = '7c1e9a42-3d5b-4f86-a0e2-9b4d6c8f1a37';
const COLD_FJORD = 'cold_fjord';

/** The rule of Every Kind named after a kind, which holds that kind's lines. */
const ruleOf = (script: Json, kind: string): Json => {
  const rules = at(script, 'folders', 0).rules;
  const rule = Array.isArray(rules) ? rules.find((each) => isJson(each) && each.label === kind) : undefined;
  if (!isJson(rule)) throw new Error(`Every Kind has no rule of ${kind}`);
  return rule;
};
const siege = (script: Json) => at(script, 'modules', 'siege');
const FULL_SIZE_PCT = 100;
/** A seat a siege may target or raid from beside the corpus's own three. */
const OTHER_SEATS = { target: 3, raider: 4 } as const;
const PICTURE_BYTES = ASSET_MAX_BYTES['image/png'];
/** Pictures at their cap that fill the assets' cap exactly. */
const FULL_PICTURES = MAX_MAP_ASSET_BYTES / PICTURE_BYTES;
const picture = (index: number, bytes: number) => ({
  id: index.toString(16).padStart(16, '0'),
  type: 'image/png',
  bytes,
  width: 1,
  height: 1,
});
const assets = (extra: number) => (meta: Json) => {
  meta.assets = [
    ...Array.from({ length: FULL_PICTURES }, (_, index) => picture(index, PICTURE_BYTES)),
    ...(extra > 0 ? [picture(FULL_PICTURES, extra)] : []),
  ];
  delete meta.picture;
};
const IDLE_BIT = bitOfName(PERSON_TRAITS, 'idle');
const TOP_BIT = MASK_BITS - 1;

/** Seats a siege may target, and the raiders that land on each, beside the stronghold's. */
const TARGETS = [
  [0, 2],
  [3, 4],
  [5, 6],
] as const;
/** A siege that sends its first launch of `landPeople` against the first `count` of {@link TARGETS}. */
const launchedAgainst = (count: number, landPeople: number) => (script: Json) => {
  const attacks = at(siege(script), 'attacks');
  attacks.targets = TARGETS.slice(0, count).map(([seat, raider]) => ({ seat, raider, at: { hx: 2, hy: 2 } }));
  at(attacks, 'launches', 0).landPeople = landPeople;
};
/** The fewest people on foot per target that pass the cap against three targets. */
const PAST_CAP_PEOPLE = Math.floor(MAX_LAUNCH_MEN / TARGETS.length) + 1;

export const CHECK_SAMPLES: readonly CheckSample[] = [
  ...[
    ['terrain.materials.names', ['heath', 'Heath']],
    ['terrain.transitions.names', ['heath shore 1', 'Heath shore 1']],
  ].flatMap(([site, names]) => {
    const [first = '', second = ''] = names as readonly string[];
    const key = site === 'terrain.materials.names' ? 'materials' : 'transitions';
    return [
      {
        check: site as string,
        map: FROST_BAY,
        document: 'terrain' as const,
        refusedWith: null,
        edit: (terrain: Json) => {
          at(terrain, key).names = [first, second];
        },
      },
      {
        check: site as string,
        map: FROST_BAY,
        document: 'terrain' as const,
        refusedWith: `repeats the name "${first}"`,
        edit: (terrain: Json) => {
          at(terrain, key).names = [first, first];
        },
      },
    ];
  }),
  {
    check: 'relates a seat to itself',
    map: FROST_BAY,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      script.relations = [{ from: 2, to: 3, stance: 'enemy' }];
    },
  },
  {
    check: 'relates a seat to itself',
    map: FROST_BAY,
    document: 'script',
    refusedWith: 'relates a seat to itself',
    edit: (script) => {
      script.relations = [{ from: 3, to: 3, stance: 'enemy' }];
    },
  },
  {
    check: 'names its seats out of order',
    map: FROST_BAY,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      script.relationFlags = [{ kind: 'locked', a: 2, b: 3 }];
    },
  },
  {
    check: 'names its seats out of order',
    map: FROST_BAY,
    document: 'script',
    refusedWith: 'names its seats out of order',
    edit: (script) => {
      script.relationFlags = [{ kind: 'locked', a: 3, b: 3 }];
    },
  },
  {
    check: 'names a bit twice',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      at(script, 'units', 0).behavior = ['idle', `bit${TOP_BIT}`];
    },
  },
  {
    check: 'names a bit twice',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: 'names a bit twice',
    edit: (script) => {
      at(script, 'units', 0).behavior = ['idle', `bit${IDLE_BIT}`];
    },
  },
  {
    check: 'names no bit of the mask',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: 'names no bit of the mask',
    edit: (script) => {
      at(script, 'units', 0).behavior = [`bit${MASK_BITS}`];
    },
  },
  {
    check: 'names no bit of the mask',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      at(script, 'units', 0).behavior = [`bit${TOP_BIT}`];
    },
  },
  ...[SUB_MAP_CAMPAIGN_ID - 1, SUB_MAP_CAMPAIGN_ID].map(
    (campaign): CheckSample => ({
      check: 'reserved for sub-maps',
      map: EVERY_KIND,
      document: 'script',
      refusedWith: campaign === SUB_MAP_CAMPAIGN_ID ? 'reserved for sub-maps' : null,
      edit: (script) => {
        at(ruleOf(script, 'unlockMap'), 'actions', 0).map = { campaign, mission: 1 };
      },
    }),
  ),
  ...[{ cap: 1 }, {}].map(
    (civilians): CheckSample => ({
      check: 'holds nothing',
      map: EVERY_KIND,
      document: 'script',
      refusedWith: Object.keys(civilians).length === 0 ? 'holds nothing' : null,
      edit: (script) => {
        at(script, 'computer', 0).civilians = civilians;
      },
    }),
  ),
  ...[['always'], ['always', 'never']].map(
    (conditions): CheckSample => ({
      check: '`not` combines one condition and `either` two',
      map: EVERY_KIND,
      document: 'script',
      refusedWith: conditions.length === 1 ? null : '`not` combines one condition and `either` two',
      edit: (script) => {
        at(script, 'computer', 1, 'conditions', 2).require = 'not';
        at(script, 'computer', 1, 'conditions', 2).conditions = conditions;
      },
    }),
  ),
  ...[
    [0, null],
    [1, 'refill starts above its max'],
  ].map(
    ([over, message]): CheckSample => ({
      check: 'script.modules.siege',
      map: COLD_FJORD,
      document: 'script',
      refusedWith: message as string | null,
      edit: (script) => {
        const refill = at(siege(script), 'guard', 'refill');
        refill.basePeople = Number(refill.maxPeople) + Number(over);
      },
    }),
  ),
  ...[
    [1, null],
    [0, 'launches must ascend'],
  ].map(
    ([after, message]): CheckSample => ({
      check: 'script.modules.siege',
      map: COLD_FJORD,
      document: 'script',
      refusedWith: message as string | null,
      edit: (script) => {
        const [first, second] = [
          at(siege(script), 'attacks', 'launches', 0),
          at(siege(script), 'attacks', 'launches', 1),
        ];
        second.atSeconds = Number(first.atSeconds) + Number(after);
      },
    }),
  ),
  ...(
    [
      [2, MAX_LAUNCH_MEN / 2, null],
      [TARGETS.length, PAST_CAP_PEOPLE, `an attack sends more than ${MAX_LAUNCH_MEN} people on foot`],
    ] as const
  ).map(
    ([count, people, message]): CheckSample => ({
      check: 'script.modules.siege',
      map: COLD_FJORD,
      document: 'script',
      refusedWith: message,
      edit: launchedAgainst(count, people),
    }),
  ),
  ...(
    [
      ['a seat is targeted twice', { seat: 0, raider: OTHER_SEATS.raider }],
      ['a raider seat attacks twice', { seat: OTHER_SEATS.target, raider: 2 }],
      ['the stronghold is a raider', { seat: OTHER_SEATS.target, raider: 1 }],
      ['a raider seat is a target', { seat: OTHER_SEATS.target, raider: 0 }],
    ] as const
  ).map(
    ([message, second]): CheckSample => ({
      check: 'script.modules.siege',
      map: COLD_FJORD,
      document: 'script',
      refusedWith: message,
      edit: (script) => {
        const attacks = at(siege(script), 'attacks');
        const [target] = Array.isArray(attacks.targets) ? attacks.targets : [];
        attacks.targets = [target, { ...second, at: { hx: 2, hy: 2 } }];
      },
    }),
  ),
  ...[1, 0].map(
    (after): CheckSample => ({
      check: 'gear steps must ascend',
      map: EVERY_KIND,
      document: 'script',
      refusedWith: after === 0 ? 'gear steps must ascend' : null,
      edit: (script) => {
        const [first, second] = [
          at(script, 'modules', 'gearSchedule', 'steps', 0),
          at(script, 'modules', 'gearSchedule', 'steps', 1),
        ];
        second.atSeconds = Number(first.atSeconds) + after;
      },
    }),
  ),
  ...[true, false].map(
    (gives): CheckSample => ({
      check: 'a gear step gives nothing',
      map: EVERY_KIND,
      document: 'script',
      refusedWith: gives ? null : 'a gear step gives nothing',
      edit: (script) => {
        const step = at(script, 'modules', 'gearSchedule', 'steps', 1);
        if (!gives) delete step.weaponUpgrades;
      },
    }),
  ),
  ...[FULL_SIZE_PCT + 1, FULL_SIZE_PCT].map(
    (scalePct): CheckSample => ({
      check: 'full size is absent',
      map: FROST_BAY,
      document: 'script',
      refusedWith: scalePct === FULL_SIZE_PCT ? 'full size is absent' : null,
      edit: (script) => {
        at(script, 'units', 3).scalePct = scalePct;
      },
    }),
  ),
  ...[{ armor: 'mail' }, {}].map(
    (equipment): CheckSample => ({
      check: 'holds nothing',
      map: FROST_BAY,
      document: 'script',
      refusedWith: Object.keys(equipment).length === 0 ? 'holds nothing' : null,
      edit: (script) => {
        at(script, 'units', 3).equipment = equipment;
      },
    }),
  ),
  ...[
    [EVERY_KIND, 'created', 'is required on a made map'],
    [COLD_FJORD, 'created', 'is not known for a converted original'],
  ].map(
    ([map, field, message]): CheckSample => ({
      check: 'meta',
      map: map as string,
      document: 'meta',
      refusedWith: message as string,
      edit: (meta) => {
        const identity = at(meta, 'identity');
        if (identity[field as string] === undefined)
          identity[field as string] = { release: '0.9.0', at: '2026-12-01T08:00:00Z' };
        else delete identity[field as string];
      },
    }),
  ),
  { check: 'meta', map: EVERY_KIND, document: 'meta', refusedWith: null, edit: () => undefined },
  ...[{ fra: 'Fjord' }, {}].map(
    (title): CheckSample => ({
      check: 'holds no language',
      map: EVERY_KIND,
      document: 'meta',
      refusedWith: Object.keys(title).length === 0 ? 'holds no language' : null,
      edit: (meta) => {
        meta.title = title;
      },
    }),
  ),
  ...[0, 1].map(
    (extra): CheckSample => ({
      check: `assets hold more than ${MAX_MAP_ASSET_BYTES} bytes together`,
      map: EVERY_KIND,
      document: 'meta',
      refusedWith: extra === 0 ? null : `assets hold more than ${MAX_MAP_ASSET_BYTES} bytes together`,
      edit: assets(extra),
    }),
  ),
];
