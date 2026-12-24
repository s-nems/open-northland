import { FIGHT_EXPERIENCE_FULL, INT32_MAX, INT32_MIN, MAX_MAP_POINT } from '@open-northland/data';
import { ASSET_MAX_BYTES, MAX_MAP_ASSET_BYTES, MAX_MAP_FILM_BYTES } from '../../src/assets.js';
import type { SubMapDocumentKind } from '../../src/files.js';
import { SUB_MAP_CAMPAIGN_ID } from '../../src/ids.js';
import { MAX_REVISION, MAX_SOURCE_FOLDER_CHARS } from '../../src/meta.js';
import { HEALTH_SHARE_MAX_PCT, HITPOINT_PERCENT_MIN } from '../../src/script/lines.js';
import { bitOfName, MASK_BITS, PERSON_TRAITS } from '../../src/script/masks.js';
import { MAX_CONVERTED_BLANK_LINES } from '../../src/texts/briefing.js';
import { MAX_TEXT_CHARS } from '../../src/texts/document.js';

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

/** A question's answers below the most it takes, so an answer past them is still one a question could
 *  offer. */
const TWO_ANSWERS = [{ text: 't1' }, { text: 't1' }];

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
/** The place of the corpus button that has a cost. */
const COSTED_BUTTON = 145;
const peoplesOf = (meta: Json): unknown[] => {
  const peoples = meta.peoples;
  if (!Array.isArray(peoples)) throw new Error('Every Kind has no peoples');
  return peoples;
};
const peopleOf = (meta: Json, at: number): Json => {
  const people = peoplesOf(meta)[at];
  if (!isJson(people)) throw new Error(`Every Kind has no custom people at ${at}`);
  return people;
};

/** The rule of Every Kind named after a kind, which holds that kind's lines. */
const ruleOf = (script: Json, kind: string): Json => {
  const rules = at(script, 'folders', 0).rules;
  const rule = Array.isArray(rules) ? rules.find((each) => isJson(each) && each.label === kind) : undefined;
  if (!isJson(rule)) throw new Error(`Every Kind has no rule of ${kind}`);
  return rule;
};
/** The first condition of `kind` in the plan of Every Kind's second computer seat. */
const planConditionOf = (script: Json, kind: string): Json => {
  const conditions = at(script, 'computer', 1).conditions;
  const row = Array.isArray(conditions)
    ? conditions.find((each) => isJson(each) && each.kind === kind)
    : undefined;
  if (!isJson(row)) throw new Error(`Every Kind's plan has no condition of ${kind}`);
  return row;
};
const FULL_SIZE_PCT = 100;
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
const FILM_BYTES = ASSET_MAX_BYTES['video/webm'];
/** Films at their cap that fill the films' cap exactly, beside the corpus map's own files. */
const FULL_FILMS = MAX_MAP_FILM_BYTES / FILM_BYTES;
const film = (index: number, bytes: number) => ({
  id: (FULL_PICTURES + 1 + index).toString(16).padStart(16, '0'),
  type: 'video/webm',
  bytes,
  poster: '0'.repeat(16),
});
const films = (extra: number) => (meta: Json) => {
  const own = Array.isArray(meta.assets) ? meta.assets : [];
  meta.assets = [
    ...own.filter((asset) => !isJson(asset) || asset.type !== 'video/webm'),
    ...Array.from({ length: FULL_FILMS }, (_, index) => film(index, FILM_BYTES)),
    ...(extra > 0 ? [film(FULL_FILMS, extra)] : []),
  ];
};
const IDLE_BIT = bitOfName(PERSON_TRAITS, 'idle');
/** What the reader says of a hit point line counting past the whole pool in percent. */
const PERCENT_REFUSAL = `counts in percent from ${HITPOINT_PERCENT_MIN} to ${HEALTH_SHARE_MAX_PCT}`;
const MIN_SECONDS_REFUSAL = 'is more than the seconds the time draws up to';
const PLAN_MIN_SECONDS_REFUSAL = '`minSeconds` is more than `maxSeconds`';
/** What the reader says of a field the line's opcode does not read. */
const IGNORED_REFUSAL = 'is not read by the opcode this line runs as';
const TOP_BIT = MASK_BITS - 1;

/** A bound the schema states, sampled on both sides: `set` writes `inside`, which the reader accepts,
 *  and `outside`, which it refuses with `message`. */
function boundary<Value>(
  site: Omit<CheckSample, 'edit' | 'refusedWith'>,
  set: (document: Json, value: Value) => void,
  inside: Value,
  outside: Value,
  message: string,
): CheckSample[] {
  return [
    { ...site, refusedWith: null, edit: (document) => set(document, inside) },
    { ...site, refusedWith: message, edit: (document) => set(document, outside) },
  ];
}
/** The converted page of Frost Bay, in Polish. */
const convertedBlocks = (briefing: Json): Json[] => {
  const blocks = at(briefing, 'pages', 1, 'converted').pol;
  if (!Array.isArray(blocks)) throw new Error('Frost Bay has no Polish converted page');
  return blocks as Json[];
};
const convertedBlock = (briefing: Json, kind: string): Json => {
  const block = convertedBlocks(briefing).find((each) => each.kind === kind);
  if (block === undefined) throw new Error(`Frost Bay's converted page has no ${kind} block`);
  return block;
};
/** Where Frost Bay's Polish converted page holds the first block of each kind a sample edits. */
const CONVERTED_AT = { paragraph: 0, blank: 1, views: 3, lookAt: 5 } as const;
/** Where Every Kind's editor page shows a node. */
const NODE_VIEW_AT = 3;
const TOO_LONG_TEXT = `Too big: expected string to have <=${MAX_TEXT_CHARS} characters`;
const PAST_MAP_POINT = `Too big: expected number to be <=${MAX_MAP_POINT}`;
const PAST_INT32 = `Too big: expected number to be <=${INT32_MAX}`;
/** What the reader says of a converted page's block: the place of the field in the page, and why. */
const convertedReason = (kind: keyof typeof CONVERTED_AT, field: string, message: string): string =>
  `converted.pol.${CONVERTED_AT[kind]}.${field}: ${message}`;

export const CHECK_SAMPLES: readonly CheckSample[] = [
  ...boundary(
    {
      check: `holds more fight experience than full (${FIGHT_EXPERIENCE_FULL})`,
      map: FROST_BAY,
      document: 'script',
    },
    (script, amount: number) => {
      at(script, 'units', 2, 'experience', 1).amount = amount;
    },
    FIGHT_EXPERIENCE_FULL,
    FIGHT_EXPERIENCE_FULL + 1,
    `holds more fight experience than full (${FIGHT_EXPERIENCE_FULL})`,
  ),
  ...boundary(
    { check: 'script.victory.goods', map: FROST_BAY, document: 'script' },
    (script, goods: readonly Json[]) => {
      at(script, 'victory', 0).goods = goods;
    },
    [{ good: 'timber', amount: 1 }],
    [],
    'Too small: expected array to have >=1 items',
  ),
  ...boundary(
    { check: 'script.units.hx', map: FROST_BAY, document: 'script' },
    (script, hx: number) => {
      at(script, 'units', 0).hx = hx;
    },
    MAX_MAP_POINT,
    MAX_MAP_POINT + 1,
    PAST_MAP_POINT,
  ),
  ...boundary(
    { check: 'script.places.hx', map: FROST_BAY, document: 'script' },
    (script, hx: number) => {
      at(script, 'places', 0).hx = hx;
    },
    INT32_MIN,
    INT32_MIN - 1,
    `Too small: expected number to be >=${INT32_MIN}`,
  ),
  ...boundary(
    { check: 'terrain.fish.hy', map: FROST_BAY, document: 'terrain' },
    (terrain, hy: number) => {
      at(terrain, 'fish', 0).hy = hy;
    },
    MAX_MAP_POINT,
    MAX_MAP_POINT + 1,
    PAST_MAP_POINT,
  ),
  ...boundary(
    { check: 'terrain.objects.names', map: FROST_BAY, document: 'terrain' },
    (terrain, name: string) => {
      at(terrain, 'objects').names = ['birch', 'boulder', name];
    },
    'palisade',
    '',
    'Too small: expected string to have >=1 characters',
  ),
  ...boundary(
    { check: 'texts.texts', map: FROST_BAY, document: 'texts' },
    (texts, length: number) => {
      at(texts, 'texts', 't1').pol = 'a'.repeat(length);
    },
    MAX_TEXT_CHARS,
    MAX_TEXT_CHARS + 1,
    TOO_LONG_TEXT,
  ),
  ...boundary(
    { check: 'briefing.converted.paragraph.words', map: FROST_BAY, document: 'briefing' },
    (briefing, length: number) => {
      convertedBlock(briefing, 'paragraph').words = 'a'.repeat(length);
    },
    MAX_TEXT_CHARS,
    MAX_TEXT_CHARS + 1,
    convertedReason('paragraph', 'words', TOO_LONG_TEXT),
  ),
  ...boundary(
    { check: 'briefing.converted.blank.lines', map: FROST_BAY, document: 'briefing' },
    (briefing, lines: number) => {
      convertedBlock(briefing, 'blank').lines = lines;
    },
    MAX_CONVERTED_BLANK_LINES,
    MAX_CONVERTED_BLANK_LINES + 1,
    convertedReason('blank', 'lines', `Too big: expected number to be <=${MAX_CONVERTED_BLANK_LINES}`),
  ),
  ...boundary(
    { check: 'briefing.converted.lookAt.hx', map: FROST_BAY, document: 'briefing' },
    (briefing, hx: number) => {
      convertedBlock(briefing, 'lookAt').hx = hx;
    },
    INT32_MAX,
    INT32_MAX + 1,
    convertedReason('lookAt', 'hx', PAST_INT32),
  ),
  ...boundary(
    { check: 'briefing.converted.views.hy', map: FROST_BAY, document: 'briefing' },
    (briefing, hy: number) => {
      at(convertedBlock(briefing, 'views'), 'views', 0).hy = hy;
    },
    INT32_MAX,
    INT32_MAX + 1,
    convertedReason('views', 'views.0.hy', PAST_INT32),
  ),
  ...boundary(
    { check: 'briefing.layout.view.shows.hx', map: EVERY_KIND, document: 'briefing' },
    (briefing, hx: number) => {
      at(briefing, 'pages', 0, 'layout', NODE_VIEW_AT, 'shows').hx = hx;
    },
    INT32_MAX,
    INT32_MAX + 1,
    `layout.${NODE_VIEW_AT}.shows.hx: ${PAST_INT32}`,
  ),
  ...(['min', 'max'] as const).flatMap((corner) =>
    boundary(
      { check: `script.start.weather.${corner}`, map: FROST_BAY, document: 'script' },
      (script, hx: number) => {
        at(script, 'start', 'weather', 0, corner).hx = hx;
      },
      INT32_MAX,
      INT32_MAX + 1,
      PAST_INT32,
    ),
  ),
  ...boundary(
    { check: 'meta.origin.copyOf.revision', map: COLD_FJORD, document: 'meta' },
    (meta, revision: number) => {
      at(meta, 'origin', 'copyOf').revision = revision;
    },
    MAX_REVISION,
    MAX_REVISION + 1,
    `Too big: expected number to be <=${MAX_REVISION}`,
  ),
  ...boundary(
    { check: 'meta.origin.folder', map: COLD_FJORD, document: 'meta' },
    (meta, folder: string) => {
      at(meta, 'origin').folder = folder;
    },
    'a',
    '',
    'Too small: expected string to have >=1 characters',
  ),
  ...boundary(
    { check: 'meta.identity.revision', map: EVERY_KIND, document: 'meta' },
    (meta, revision: number) => {
      at(meta, 'identity').revision = revision;
    },
    MAX_REVISION,
    MAX_REVISION + 1,
    `Too big: expected number to be <=${MAX_REVISION}`,
  ),
  ...boundary(
    { check: 'is past the map revision', map: FROST_BAY, document: 'meta' },
    (meta, past: number) => {
      const identity = at(meta, 'identity');
      at(identity, 'version').revision = Number(identity.revision) + past;
    },
    0,
    1,
    'is past the map revision',
  ),
  ...boundary(
    { check: 'meta.origin.folder', map: COLD_FJORD, document: 'meta' },
    (meta, length: number) => {
      at(meta, 'origin').folder = 'a'.repeat(length);
    },
    MAX_SOURCE_FOLDER_CHARS,
    MAX_SOURCE_FOLDER_CHARS + 1,
    `Too big: expected string to have <=${MAX_SOURCE_FOLDER_CHARS} characters`,
  ),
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
    check: 'holds a node for a seat, which only a place each seat has one of does',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      at(script, 'places', 0).perSeat = true;
      at(script, 'places', 0).seatNodes = [{ seat: 1, hx: 2, hy: 2 }];
    },
  },
  {
    check: 'holds a node for a seat, which only a place each seat has one of does',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: 'holds a node for a seat, which only a place each seat has one of does',
    edit: (script) => {
      at(script, 'places', 0).seatNodes = [{ seat: 1, hx: 2, hy: 2 }];
    },
  },
  {
    check: 'names an answer for a computer seat that it does not offer',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      at(script, 'questions', 0).answers = TWO_ANSWERS;
      at(script, 'questions', 0).computerAnswer = TWO_ANSWERS.length;
    },
  },
  {
    check: 'names an answer for a computer seat that it does not offer',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: 'names an answer for a computer seat that it does not offer',
    edit: (script) => {
      at(script, 'questions', 0).answers = TWO_ANSWERS;
      at(script, 'questions', 0).computerAnswer = TWO_ANSWERS.length + 1;
    },
  },
  {
    check: 'names a good of its cost twice',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      at(script, 'buttons', COSTED_BUTTON).cost = [
        { good: 'timber', amount: 5 },
        { good: 'stone', amount: 5 },
      ];
    },
  },
  {
    check: 'names a good of its cost twice',
    map: EVERY_KIND,
    document: 'script',
    refusedWith: 'names a good of its cost twice',
    edit: (script) => {
      at(script, 'buttons', COSTED_BUTTON).cost = [
        { good: 'timber', amount: 5 },
        { good: 'timber', amount: 5 },
      ];
    },
  },
  {
    check: 'gives an option, which a counter each seat has one of does not',
    map: FROST_BAY,
    document: 'script',
    refusedWith: null,
    edit: (script) => {
      at(script, 'counters', 0).perSeat = true;
      delete at(script, 'counters', 0).option;
    },
  },
  {
    check: 'gives an option, which a counter each seat has one of does not',
    map: FROST_BAY,
    document: 'script',
    refusedWith: 'gives an option, which a counter each seat has one of does not',
    edit: (script) => {
      at(script, 'counters', 0).perSeat = true;
      at(script, 'counters', 0).option = {
        title: 't1',
        choices: [
          { value: 0, title: 't1' },
          { value: 1, title: 't1' },
        ],
      };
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
  // A group sent to a point reads neither end of a march; the default is a field left out.
  ...['fromEnd', 'atEnd'].flatMap((field) =>
    [false, true].map(
      (set): CheckSample => ({
        check: IGNORED_REFUSAL,
        map: EVERY_KIND,
        document: 'script',
        refusedWith: set ? IGNORED_REFUSAL : null,
        edit: (script) => {
          const values = field === 'fromEnd' ? [false, true] : ['stay', 'loop'];
          at(ruleOf(script, 'sendGroup'), 'actions', 0)[field] = values[Number(set)];
        },
      }),
    ),
  ),
  ...[HEALTH_SHARE_MAX_PCT, HEALTH_SHARE_MAX_PCT + 1].map(
    (amount): CheckSample => ({
      check: PERCENT_REFUSAL,
      map: EVERY_KIND,
      document: 'script',
      refusedWith: amount > HEALTH_SHARE_MAX_PCT ? PERCENT_REFUSAL : null,
      edit: (script) => {
        at(ruleOf(script, 'repairBuildings'), 'actions', 1).amount = amount;
      },
    }),
  ),
  // A random time draws from its fewest seconds up to its seconds, which may be the same.
  ...[0, 1].map(
    (past): CheckSample => ({
      check: MIN_SECONDS_REFUSAL,
      map: EVERY_KIND,
      document: 'script',
      refusedWith: past > 0 ? MIN_SECONDS_REFUSAL : null,
      edit: (script) => {
        const line = at(ruleOf(script, 'randomTimePassed'), 'conditions', 1);
        line.minSeconds = Number(line.seconds) + past;
      },
    }),
  ),
  // A plan's random time draws from its fewest seconds up to its most, which may be the same.
  ...[0, 1].map(
    (past): CheckSample => ({
      check: PLAN_MIN_SECONDS_REFUSAL,
      map: EVERY_KIND,
      document: 'script',
      refusedWith: past > 0 ? PLAN_MIN_SECONDS_REFUSAL : null,
      edit: (script) => {
        const row = planConditionOf(script, 'randomTimeSinceStart');
        row.minSeconds = Number(row.maxSeconds) + past;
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
  ...(
    [
      ['names a hero exactly when its profession is hero', { profession: 'hero' }],
      ['gives a stage or a sex to another profession than civilian', { stage: 'child' }],
      ['gives a weapon to another profession than soldier', { equipment: { weapon: 'pike' } }],
      ['names a hero without his people', { profession: 'hero', hero: 'unarmed' }],
    ] as const
  ).flatMap(([message, fields]) =>
    [null, message].map(
      (refusedWith): CheckSample => ({
        check: message,
        map: FROST_BAY,
        document: 'script',
        refusedWith,
        edit: (script) => {
          // The fifth unit is a porter of his seat's people who holds nothing.
          if (refusedWith !== null) Object.assign(at(script, 'units', 4), fields);
        },
      }),
    ),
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
  {
    check: 'meta.items.values',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: null,
    edit: (meta) => {
      at(meta, 'items', 1).values = {
        weaponDamage: [
          { armor: 0, value: 120 },
          { armor: 1, value: 80 },
        ],
      };
    },
  },
  {
    check: 'meta.items.values',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'listed twice',
    edit: (meta) => {
      at(meta, 'items', 1).values = {
        weaponDamage: [
          { armor: 1, value: 120 },
          { armor: 1, value: 80 },
        ],
      };
    },
  },
  {
    check: 'meta',
    map: FROST_BAY,
    document: 'meta',
    refusedWith: 'is for a map listed for multiplayer',
    edit: (meta) => {
      at(meta, 'listing').types = ['userSinglePlayer'];
    },
  },
  {
    check: 'meta',
    map: COLD_FJORD,
    document: 'meta',
    refusedWith: 'is for a converted original listed in a campaign',
    edit: (meta) => {
      at(meta, 'listing').types = ['singlePlayer'];
    },
  },
  {
    check: 'meta',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'is for a converted original listed in a campaign',
    edit: (meta) => {
      at(meta, 'listing').campaignMission = { campaign: 1, mission: 2 };
    },
  },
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
      check: `assets other than films hold more than ${MAX_MAP_ASSET_BYTES} bytes together`,
      map: EVERY_KIND,
      document: 'meta',
      refusedWith:
        extra === 0 ? null : `assets other than films hold more than ${MAX_MAP_ASSET_BYTES} bytes together`,
      edit: assets(extra),
    }),
  ),
  ...[0, 1].map(
    (extra): CheckSample => ({
      check: `films hold more than ${MAX_MAP_FILM_BYTES} bytes together`,
      map: EVERY_KIND,
      document: 'meta',
      refusedWith: extra === 0 ? null : `films hold more than ${MAX_MAP_FILM_BYTES} bytes together`,
      edit: films(extra),
    }),
  ),
  {
    check: 'meta.peoples',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'listed twice',
    edit: (meta) => {
      const peoples = peoplesOf(meta);
      peoples.push(structuredClone(peopleOf(meta, 0)));
    },
  },
  {
    check: 'meta.peoples',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: null,
    edit: (meta) => {
      peopleOf(meta, 0).name = 'Another Custom Source';
    },
  },
  {
    check: 'Use lowercase letters, digits and hyphens',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'Use lowercase letters, digits and hyphens',
    edit: (meta) => {
      peopleOf(meta, 0).id = 'BadId';
    },
  },
  {
    check: 'Use lowercase letters, digits and hyphens',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: null,
    edit: (meta) => {
      peopleOf(meta, 0).id = 'good-id';
    },
  },
  {
    check: 'Names must be unique within a list',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'Names must be unique within a list',
    edit: (meta) => {
      at(peopleOf(meta, 1), 'names').male = ['Aron', 'aron'];
    },
  },
  {
    check: 'Names must be unique within a list',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: null,
    edit: (meta) => {
      at(peopleOf(meta, 1), 'names').male = ['Aron', 'Bera'];
    },
  },
  {
    check: 'Names must be normalized single words without control characters',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'Names must be normalized single words without control characters',
    edit: (meta) => {
      at(peopleOf(meta, 1), 'names').male = ['Ar on'];
    },
  },
  {
    check: 'Names must be normalized single words without control characters',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: null,
    edit: (meta) => {
      at(peopleOf(meta, 1), 'names').male = ['Arne'];
    },
  },
  {
    check: 'meta.peoples.settlerArt',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'listed twice',
    edit: (meta) => {
      const slots = at(peopleOf(meta, 1), 'settlerArt').slots;
      if (!Array.isArray(slots)) throw new Error('Every Kind has no settler-art slots');
      slots.push(structuredClone(slots[0]));
    },
  },
  {
    check: 'meta.peoples.settlerArt',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: null,
    edit: (meta) => {
      peopleOf(meta, 1).settlerArt = { tribe: 'fjordfolk' };
    },
  },
  {
    check: 'meta.peoples.settlerArt.slots',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: 'a body slot takes one graphic',
    edit: (meta) => {
      const art = at(peopleOf(meta, 1), 'settlerArt');
      const slots = art.slots;
      const graphics = art.graphics;
      if (!Array.isArray(slots) || !Array.isArray(graphics)) {
        throw new Error('Every Kind has no settler-art graphics');
      }
      const graphic = structuredClone(graphics[0]);
      slots.push({ job: 7, part: 'body', graphics: [graphic, structuredClone(graphic)] });
    },
  },
  {
    check: 'meta.peoples.settlerArt.slots',
    map: EVERY_KIND,
    document: 'meta',
    refusedWith: null,
    edit: (meta) => {
      const art = at(peopleOf(meta, 1), 'settlerArt');
      const slots = art.slots;
      const graphics = art.graphics;
      if (!Array.isArray(slots) || !Array.isArray(graphics)) {
        throw new Error('Every Kind has no settler-art graphics');
      }
      slots.push({ job: 7, part: 'head', graphics: [structuredClone(graphics[0])] });
    },
  },
];
