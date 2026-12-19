import { type Seat, Stance } from '@open-northland/data';
import { groupOf } from '@open-northland/editor/players';
import {
  type Ask,
  doneAtStart,
  type GroupChoice,
  LIGHT_MOODS,
  type LightMood,
  nextObjective,
  type Outcome,
  type PageChoice,
  type PlaceChoice,
  type RevealedArea,
  type Reward,
  type Sky,
  type Taken,
  type Trigger,
  type Troop,
  type Unlockable,
} from '@open-northland/editor/rules';
import {
  GROUP_ID_PREFIXES,
  type GroupId,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  type PageId,
  ROUTE_NODES_MAX,
  ROUTE_NODES_MIN,
  type Rule,
  type RuleId,
  type TributeId,
  type UnitId,
  WEATHER_DENSITY_MAX,
  WEATHER_DENSITY_STEP,
} from '@open-northland/map-format';
import { isRecord } from '../envelope.js';
import { problem } from '../problems.js';
import {
  byKind,
  content,
  type Fields,
  integer,
  listOf,
  node,
  objectOf,
  oneOf,
  orWord,
  type Reader,
  reader,
  ref,
  seat,
  seatTribe,
  words,
} from './read.js';

/** The unit kind each group kind a recipe makes takes in. */
const MEMBER_KINDS = { people: 'person', vehicles: 'vehicle', buildings: 'building' } as const;
type MadeGroupKind = keyof typeof MEMBER_KINDS;

export const count = integer(1);
export const seconds = integer(0);

/** A label of the author's, at most the format's length. */
export const label: Reader<string> = reader(
  `a label of 1 to ${MAX_LABEL_CHARS} characters`,
  (raw, path, context) => {
    if (typeof raw === 'string' && raw.trim() !== '' && raw.length <= MAX_LABEL_CHARS) return raw;
    context.problems.push(
      problem(path, 'invalidValue', `got ${JSON.stringify(raw)}. It takes ${label.takes}.`),
    );
    return undefined;
  },
);

const PLACE_TAKES = {
  point: 'a point id "p<n>" or $name, or a new point {"node": "hx,hy", "label"?}',
  area: 'an area id "a<n>" or $name, or a new area {"node": "hx,hy", "range": hexes, "label"?}',
  square: 'a square id "sq<n>" or $name, or a new square {"node": "hx,hy", "range": hexes, "label"?}',
  route: `a route id "rt<n>" or $name, or a new route {"nodes": ["hx,hy", ...] ${ROUTE_NODES_MIN} to ${ROUTE_NODES_MAX} in walking order, "label"?}`,
} as const;
type PlaceKind = keyof typeof PLACE_TAKES;

const routeNodes = listOf(node, ROUTE_NODES_MIN, ROUTE_NODES_MAX);

/** A place of `kind` the scope holds, or a new one under `named` unless it says its own label. */
export function place<Kind extends PlaceKind>(kind: Kind, named: string): Reader<PlaceChoice<Kind>> {
  const held = ref('place', PLACE_TAKES[kind], kind);
  return reader(PLACE_TAKES[kind], (raw, path, context) => {
    if (typeof raw === 'string') {
      const id = held.read(raw, path, context);
      // A held place of `kind` carries that kind's id prefix.
      return id === undefined ? undefined : ({ held: id } as PlaceChoice<Kind>);
    }
    if (kind === 'route')
      return objectOf(raw, path, context, ['nodes', 'label'], (fields) => {
        const nodes = fields.need('nodes', routeNodes);
        const own = fields.maybe('label', label, named);
        if (nodes === undefined || own === undefined) return undefined;
        const made = { kind, nodes: nodes.map(({ hx, hy }) => ({ hx, hy })) };
        // The new place is a route, the member of the union its choice takes.
        return { place: made, label: own } as PlaceChoice<Kind>;
      });
    const keys = kind === 'point' ? ['node', 'label'] : ['node', 'range', 'label'];
    return objectOf(raw, path, context, keys, (fields) => {
      const at = fields.need('node', node);
      const range = kind === 'point' ? 0 : fields.need('range', integer(0));
      const own = fields.maybe('label', label, named);
      if (at === undefined || range === undefined || own === undefined) return undefined;
      const made = kind === 'point' ? { kind, hx: at.hx, hy: at.hy } : { kind, hx: at.hx, hy: at.hy, range };
      // The new place is of `kind`, the member of the union its choice takes.
      return { place: made, label: own } as PlaceChoice<Kind>;
    });
  });
}

/** An area, or the whole map. */
export const revealed = (named: string): Reader<RevealedArea> => orWord(place('area', named), 'wholeMap');

/** A group of `kind` the scope holds, or a new one under `named` that takes in placed units. */
export function group(kind: MadeGroupKind, named: string): Reader<GroupChoice> {
  const takes = `a ${kind} group id "${GROUP_ID_PREFIXES[kind]}<n>" or $name, or a new group {"label"?, "members"?: [unit ids]}`;
  const held = ref(kind, takes, kind);
  return reader(takes, (raw, path, context) => {
    if (typeof raw === 'string') {
      const id = held.read(raw, path, context);
      // A held group's id carries the group prefix.
      return id === undefined ? undefined : { held: id as GroupId };
    }
    return objectOf(raw, path, context, ['label', 'members'], (fields) => {
      const own = fields.maybe('label', label, named);
      const members = fields.maybe('members', listOf(member(kind), 0, MAX_LIST_ENTRIES), []);
      return own === undefined || members === undefined ? undefined : { label: own, members };
    });
  });
}

/** A seat's headquarters as a group of buildings: the group they stand in where it holds every
 *  headquarters of the seat and nothing else, else a new group under `named` of them all where none
 *  stands in a group, as a new group would take a unit out of the group it stands in. */
export function headquarters(named: string): Reader<GroupChoice> {
  return reader('a seat number whose headquarters stands on the map', (raw, path, context) => {
    const owner = seat.read(raw, path, context);
    if (owner === undefined) return undefined;
    const { units } = context.batch.documents.script;
    const { isHeadquarters } = context.batch.ports.content.checks;
    const isOwn = (unit: (typeof units)[number]) =>
      unit.kind === 'building' && unit.seat === owner && isHeadquarters(unit);
    const own = units.filter(isOwn);
    if (own.length === 0) {
      const message = `got ${owner}; seat ${owner} has no headquarters on the map. Name a group of its buildings in "buildings" instead.`;
      context.problems.push(problem(path, 'invalidValue', message));
      return undefined;
    }
    const groups = own.map(groupOf);
    const [only] = groups;
    if (only !== undefined && groups.every((group) => group === only)) {
      if (units.every((unit) => groupOf(unit) !== only || isOwn(unit))) return { held: only };
      const message = `got ${owner}; seat ${owner}'s headquarters stands in ${only} beside other units, and a new group would take it out of ${only}. Name "buildings": "${only}" to lose once all of ${only} is gone, or move the headquarters out of it first.`;
      context.problems.push(problem(path, 'invalidValue', message));
      return undefined;
    }
    if (groups.every((group) => group === undefined))
      return { label: named, members: own.map((unit) => unit.id) };
    const grouped = own.flatMap((unit) => {
      const group = groupOf(unit);
      return group === undefined ? [] : [`${unit.id} out of ${group}`];
    });
    const where = own.map((unit) => `${unit.id} in ${groupOf(unit) ?? 'no group'}`).join(', ');
    const message = `got ${owner}; seat ${owner}'s headquarters stand apart: ${where}, and a new group of them all would take ${grouped.join(', ')}. Put them all into one group that holds nothing else, or name "buildings" instead.`;
    context.problems.push(problem(path, 'invalidValue', message));
    return undefined;
  });
}

/** A placed unit of the scope that a group of `kind` takes in. */
function member(kind: MadeGroupKind): Reader<UnitId> {
  const wanted = MEMBER_KINDS[kind];
  const takes = `a placed ${wanted}'s unit id "u<n>"`;
  return reader(takes, (raw, path, context) => {
    const unit = context.batch.documents.script.units.find((each) => each.id === raw);
    if (unit !== undefined && unit.kind === wanted) return unit.id;
    const message =
      unit === undefined
        ? `got ${JSON.stringify(raw)}. It takes ${takes} the map holds; a unit this batch creates joins a group by its own group field.`
        : `got "${unit.id}", a ${unit.kind}. A ${kind} group takes ${wanted}s.`;
    context.problems.push(problem(path, unit === undefined ? 'unknownId' : 'wrongKind', message));
    return undefined;
  });
}

/** A briefing page the scope holds, or a new one of a title and a body. */
export const page: Reader<PageChoice> = reader(
  'a page id "pg<n>" or $name, or a new page {"title": words, "body": words}',
  (raw, path, context) => {
    if (typeof raw === 'string') {
      const id = ref('page', page.takes).read(raw, path, context);
      // A page id carries the page prefix.
      return id === undefined ? undefined : { held: id as PageId };
    }
    return objectOf(raw, path, context, ['title', 'body'], (fields) => {
      const title = fields.need('title', words);
      const body = fields.need('body', words);
      return title === undefined || body === undefined ? undefined : { title, body };
    });
  },
);

/** Rule `id` as a create of the batch writes it, as far as a recipe reads a rule it names: its
 *  header and its conditions. */
export function ruleAsWritten(value: unknown, id: string): Rule {
  const written = isRecord(value) ? value : {};
  const conditions = Array.isArray(written.conditions) ? written.conditions : [];
  return {
    id,
    require: written.require === 'any' || written.require === 'none' ? written.require : 'all',
    conditions,
    actions: [],
    ...(written.active === false ? {} : { active: true }),
    ...(written.skip === true ? { skip: true } : {}),
    ...(written.objective === undefined ? {} : { objective: 't0' }),
  } as Rule;
}

/** A rule the scope holds or the batch creates that `fits` what the recipe asks, `why` saying it. */
function fittingRule(takes: string, fits: (rule: Rule) => boolean, why: string): Reader<RuleId> {
  const held = ref('rule', takes);
  return reader(takes, (raw, path, context) => {
    const id = held.read(raw, path, context);
    if (id === undefined) return undefined;
    const { batch } = context;
    const entry = typeof raw === 'string' ? batch.batchNames.get(raw) : undefined;
    const op = entry === undefined ? undefined : batch.ops[entry.op];
    const rule =
      op !== undefined && op !== null && op.op === 'create'
        ? ruleAsWritten(op.value, id)
        : batch.storedRule(id)?.rule;
    if (rule === undefined || fits(rule)) return id as RuleId;
    context.problems.push(problem(path, 'invalidValue', `got ${JSON.stringify(raw)}, ${why}`));
    return undefined;
  });
}

/** The next objective: a rule off at the start with an objective text. */
export const nextRule = fittingRule(
  'a rule id "r<n>" or $name of a rule off at the start with an objective text',
  nextObjective,
  'which is on at the start or has no objective text; the next objective is switched on and shown, so it is off at the start and has an objective.',
);

/** A rule whose firing a later rule can wait for. */
const firedRule = fittingRule(
  'a rule id "r<n>" or $name of a rule that waits for a condition',
  (rule) => doneAtStart(rule) === null,
  'which the game reads as fired from the start (skipped, no conditions, or "none" of them): the trigger would hold at once.',
);

const TRIGGER_TAKES =
  'a trigger {"kind": "start"} | "time" {seconds} | "rule" {rule} | "met" {player, other} | "reached" {who: {"seat": n} or {"group": group}, area} | "tribute" {tribute} | "died" {people} | "defeated" {player}';

/** Who reaching an area counts. */
const reacher = (named: string): Reader<{ readonly seat: Seat } | { readonly group: GroupChoice }> =>
  reader('{"seat": n} or {"group": group}', (raw, path, context) =>
    isRecord(raw) && 'group' in raw
      ? objectOf(raw, path, context, ['group'], (fields) => {
          const chosen = fields.need('group', group('people', named));
          return chosen === undefined ? undefined : { group: chosen };
        })
      : objectOf(raw, path, context, ['seat'], (fields) => {
          const chosen = fields.need('seat', seat);
          return chosen === undefined ? undefined : { seat: chosen };
        }),
  );

/** The trigger readers by kind, new places and groups named after `named`. */
function triggerKinds(named: { readonly area: string; readonly group: string }) {
  return {
    start: { keys: [], build: () => ({ kind: 'start' }) as const },
    time: {
      keys: ['seconds'],
      build: (fields: Fields) => {
        const after = fields.need('seconds', seconds);
        return after === undefined ? undefined : ({ kind: 'time', seconds: after } as const);
      },
    },
    rule: {
      keys: ['rule'],
      build: (fields: Fields) => {
        const rule = fields.need('rule', firedRule);
        return rule === undefined ? undefined : ({ kind: 'rule', rule } as const);
      },
    },
    met: {
      keys: ['player', 'other'],
      build: (fields: Fields) => {
        const player = fields.need('player', seat);
        const other = fields.need('other', seat);
        return player === undefined || other === undefined
          ? undefined
          : ({ kind: 'met', player, other } as const);
      },
    },
    reached: {
      keys: ['who', 'area'],
      build: (fields: Fields) => {
        const who = fields.need('who', reacher(named.group));
        const area = fields.need('area', place('area', named.area));
        return who === undefined || area === undefined
          ? undefined
          : ({ kind: 'reached', who, area } as const);
      },
    },
    tribute: {
      keys: ['tribute'],
      build: (fields: Fields) => {
        const tribute = fields.need('tribute', ref('tribute', 'a tribute id "tr<n>" or $name'));
        // A tribute id carries the tribute prefix.
        return tribute === undefined
          ? undefined
          : ({ kind: 'tribute', tribute: tribute as TributeId } as const);
      },
    },
    died: {
      keys: ['people'],
      build: (fields: Fields) => {
        const people = fields.need('people', group('people', named.group));
        return people === undefined ? undefined : ({ kind: 'died', people } as const);
      },
    },
    defeated: {
      keys: ['player'],
      build: (fields: Fields) => {
        const player = fields.need('player', seat);
        return player === undefined ? undefined : ({ kind: 'defeated', player } as const);
      },
    },
  };
}

export const trigger = (named: { readonly area: string; readonly group: string }): Reader<Trigger> =>
  byKind<Trigger>(TRIGGER_TAKES, triggerKinds(named));

/** What an objective asks: goods brought, a building count, inhabitants, or a trigger of its kinds. */
export function ask(named: { readonly area: string; readonly group: string }) {
  const { reached, tribute, defeated, met, died } = triggerKinds(named);
  return byKind<Ask>(
    'an ask {"kind": "goods", good, amount, area} | "build" {houseType, amount} | "people" {amount} | "reached" | "tribute" | "defeated" | "met" | "died" as a trigger',
    {
      goods: {
        keys: ['good', 'amount', 'area'],
        build: (fields) => {
          const good = fields.need('good', content('good'));
          const amount = fields.need('amount', count);
          const area = fields.need('area', place('area', named.area));
          if (good === undefined || amount === undefined || area === undefined) return undefined;
          return { kind: 'goods', good, amount, area };
        },
      },
      build: {
        keys: ['houseType', 'amount'],
        build: (fields) => {
          const houseType = fields.need('houseType', content('houseType'));
          const amount = fields.need('amount', count);
          return houseType === undefined || amount === undefined
            ? undefined
            : { kind: 'build', houseType, amount };
        },
      },
      people: {
        keys: ['amount'],
        build: (fields) => {
          const amount = fields.need('amount', count);
          return amount === undefined ? undefined : { kind: 'people', amount };
        },
      },
      reached,
      tribute,
      defeated,
      met,
      died,
    },
  );
}

/** The tribe a spawn or unlock of a reward takes: the one given, else the seat's. */
function tribeOf(fields: Fields, player: Seat): string | undefined {
  const given = fields.maybe('tribe', content('tribe'), null);
  return given === null ? seatTribe(fields.context, player) : given;
}

const unlockable: Reader<Unlockable> = byKind<Unlockable>(
  '{"kind": "house", houseType} | {"kind": "job", job} | {"kind": "good", good}',
  {
    house: {
      keys: ['houseType'],
      build: (fields) => {
        const houseType = fields.need('houseType', content('houseType'));
        return houseType === undefined ? undefined : { kind: 'house', houseType };
      },
    },
    job: {
      keys: ['job'],
      build: (fields) => {
        const job = fields.need('job', content('job'));
        return job === undefined ? undefined : { kind: 'job', job };
      },
    },
    good: {
      keys: ['good'],
      build: (fields) => {
        const good = fields.need('good', content('good'));
        return good === undefined ? undefined : { kind: 'good', good };
      },
    },
  },
);

/** What `player` gets: goods, men or a vehicle at a point, an unlock, a reveal or an attitude. */
export function reward(
  player: Seat,
  named: { readonly point: string; readonly area: string },
): Reader<Reward> {
  return byKind<Reward>(
    'a reward {"kind": "goods", good, amount} | "units" {job, amount, point, tribe?} | "vehicle" {vehicleType, point, tribe?} | "unlock" {thing, tribe?} | "reveal" {area | "wholeMap"} | "attitude" {other, stance}',
    {
      goods: {
        keys: ['good', 'amount'],
        build: (fields) => {
          const good = fields.need('good', content('good'));
          const amount = fields.need('amount', count);
          return good === undefined || amount === undefined ? undefined : { kind: 'goods', good, amount };
        },
      },
      units: {
        keys: ['job', 'amount', 'point', 'tribe'],
        build: (fields) => {
          const job = fields.need('job', content('job'));
          const amount = fields.need('amount', count);
          const point = fields.need('point', place('point', named.point));
          const tribe = tribeOf(fields, player);
          if (job === undefined || amount === undefined || point === undefined || tribe === undefined)
            return undefined;
          return { kind: 'units', tribe, job, amount, point };
        },
      },
      vehicle: {
        keys: ['vehicleType', 'point', 'tribe'],
        build: (fields) => {
          const vehicleType = fields.need('vehicleType', content('vehicleType'));
          const point = fields.need('point', place('point', named.point));
          const tribe = tribeOf(fields, player);
          if (vehicleType === undefined || point === undefined || tribe === undefined) return undefined;
          return { kind: 'vehicle', tribe, vehicleType, point };
        },
      },
      unlock: {
        keys: ['thing', 'tribe'],
        build: (fields) => {
          const thing = fields.need('thing', unlockable);
          const tribe = tribeOf(fields, player);
          return thing === undefined || tribe === undefined ? undefined : { kind: 'unlock', tribe, thing };
        },
      },
      reveal: {
        keys: ['area'],
        build: (fields) => {
          const area = fields.need('area', revealed(named.area));
          return area === undefined ? undefined : { kind: 'reveal', area };
        },
      },
      attitude: {
        keys: ['other', 'stance'],
        build: (fields) => {
          const other = fields.need('other', seat);
          const stance = fields.need('stance', oneOf(Stance.options));
          if (other === undefined || stance === undefined) return undefined;
          if (other === player) {
            fields.context.problems.push(
              problem(
                [...fields.path, 'other'],
                'invalidValue',
                `got ${other}, the rewarded seat itself. An attitude names another seat.`,
              ),
            );
            return undefined;
          }
          return { kind: 'attitude', other, stance };
        },
      },
    },
  );
}

/** Which parts of an outcome a recipe takes. */
type OutcomePart = 'reveal' | 'next' | 'page';

/** An outcome of the parts `parts`, each left out or null for none. */
export function outcome<const Part extends OutcomePart>(
  parts: readonly Part[],
  named: { readonly area: string },
): Reader<Pick<Outcome, Part>> {
  const takes = `{${parts.map((part) => `"${part}"?`).join(', ')}}: ${parts
    .map((part) => OUTCOME_TEXTS[part])
    .join('; ')}`;
  return reader(takes, (raw, path, context) =>
    objectOf(raw, path, context, parts, (fields) => {
      const read = {
        reveal: parts.includes('reveal' as Part) ? fields.maybe('reveal', revealing(named.area), null) : null,
        next: parts.includes('next' as Part) ? fields.maybe('next', nextRule, null) : null,
        page: parts.includes('page' as Part) ? fields.maybe('page', page, null) : null,
      };
      if (read.reveal === undefined || read.next === undefined || read.page === undefined) return undefined;
      // The parts not asked for are read as null and left out by the pick.
      return read as Pick<Outcome, Part>;
    }),
  );
}

const OUTCOME_TEXTS: Readonly<Record<OutcomePart, string>> = {
  reveal: 'reveal {"player": seat, "area": area or "wholeMap"}',
  next: 'next, the next objective: a rule off at the start with an objective text, switched on and shown',
  page: 'page, shown without opening the mission book',
};

const revealing = (named: string): Reader<Outcome['reveal']> =>
  reader(OUTCOME_TEXTS.reveal, (raw, path, context) =>
    objectOf(raw, path, context, ['player', 'area'], (fields) => {
      const player = fields.need('player', seat);
      const area = fields.need('area', revealed(named));
      return player === undefined || area === undefined ? undefined : { player, area };
    }),
  );

/** Men of one job and the goods each gets as he comes. */
export const troop: Reader<Troop> = reader(
  '{"job", "amount", "arming"?: [good, ...]}',
  (raw, path, context) =>
    objectOf(raw, path, context, ['job', 'amount', 'arming'], (fields) => {
      const job = fields.need('job', content('job'));
      const amount = fields.need('amount', count);
      const arming = fields.maybe('arming', listOf(content('good'), 0, MAX_LIST_ENTRIES), []);
      if (job === undefined || amount === undefined || arming === undefined) return undefined;
      return arming.length === 0 ? { job, amount } : { job, amount, arming };
    }),
);

/** What a seat takes over. */
export function taken(named: { readonly area: string; readonly group: string }): Reader<Taken> {
  return byKind<Taken>(
    'taken {"kind": "all", village} | "area" {village, area} | "people" {group} | "vehicles" {group}',
    {
      all: {
        keys: ['village'],
        build: (fields) => {
          const village = fields.need('village', seat);
          return village === undefined ? undefined : { kind: 'all', village };
        },
      },
      area: {
        keys: ['village', 'area'],
        build: (fields) => {
          const village = fields.need('village', seat);
          const area = fields.need('area', place('area', named.area));
          return village === undefined || area === undefined ? undefined : { kind: 'area', village, area };
        },
      },
      people: {
        keys: ['group'],
        build: (fields) => {
          const chosen = fields.need('group', group('people', named.group));
          return chosen === undefined ? undefined : { kind: 'people', group: chosen };
        },
      },
      vehicles: {
        keys: ['group'],
        build: (fields) => {
          const chosen = fields.need('group', group('vehicles', named.group));
          return chosen === undefined ? undefined : { kind: 'vehicles', group: chosen };
        },
      },
    },
  );
}

/** A weather line's density: 0 to full, in the game's steps. */
const density: Reader<number> = reader(
  `a whole number 0 to ${WEATHER_DENSITY_MAX} in steps of ${WEATHER_DENSITY_STEP}`,
  (raw, path, context) => {
    if (
      typeof raw === 'number' &&
      Number.isInteger(raw) &&
      raw >= 0 &&
      raw <= WEATHER_DENSITY_MAX &&
      raw % WEATHER_DENSITY_STEP === 0
    )
      return raw;
    context.problems.push(
      problem(path, 'invalidValue', `got ${JSON.stringify(raw)}. density takes ${density.takes}.`),
    );
    return undefined;
  },
);

export const sky: Reader<Sky> = byKind<Sky>('{"kind": "rain" | "snow", density} | {"kind": "clear"}', {
  rain: {
    keys: ['density'],
    build: (fields) => {
      const thick = fields.need('density', density);
      return thick === undefined ? undefined : { kind: 'rain', density: thick };
    },
  },
  snow: {
    keys: ['density'],
    build: (fields) => {
      const thick = fields.need('density', density);
      return thick === undefined ? undefined : { kind: 'snow', density: thick };
    },
  },
  clear: { keys: [], build: () => ({ kind: 'clear' }) },
});

export const light: Reader<LightMood> = oneOf(Object.keys(LIGHT_MOODS) as LightMood[]);
