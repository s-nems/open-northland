import { hexDistanceBetween, type Language, type Seat } from '@open-northland/data';
import { type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import { groupMembers, type ScriptIndex, signalLines, tributeLines } from '@open-northland/editor/rules';
import { textUses } from '@open-northland/editor/texts';
import type { Group, Place, RuleId, TextId, TributeId, Unit } from '@open-northland/map-format';
import { z } from 'zod';
import { type ListRow, listPage, readCursor, rowsOf } from '../budget/index.js';
import { openCall, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { type RuleReading, ruleReading } from '../script/index.js';
import type { AgentSession } from '../session/index.js';
import { type Node, NodeArg, nodeOf, parseArgs } from './args.js';
import { knownIds, scopeIds, type ThingKind } from './ids.js';
import { answered, listRoom } from './reply.js';
import { scriptUsers, textUsers, type User, usedByText } from './uses.js';
import { mapLanguages, oneLine, readText, writtenIn } from './words.js';

/** The kinds `find_things` lists, in its order, after the document shapes. */
export const FOUND_KINDS = [
  'point',
  'area',
  'square',
  'group',
  'unit',
  'signal',
  'tribute',
  'text',
  'page',
] as const;
export type FoundKind = (typeof FOUND_KINDS)[number];

export const FindThingsArgs = z.strictObject({
  scope: z.string().optional().describe('"main" or a sub-map id; required on a map with sub-maps.'),
  kinds: z.array(z.enum(FOUND_KINDS)).optional().describe('Only these kinds; all when left out.'),
  seat: z
    .union([z.number().int().min(0), z.literal('wild')])
    .optional()
    .describe('Only units of this seat and groups with a member of it.'),
  within: z
    .strictObject({ node: NodeArg, distance: z.number().int().min(0) })
    .optional()
    .describe('Only places and units at most `distance` hexes from `node`.'),
  label_like: z
    .string()
    .optional()
    .describe("Case-insensitive part of a label, a unit's content name or a text."),
  unused: z.boolean().optional().describe('true: only things nothing names (a group also without members).'),
  uses_of: z.string().optional().describe('A rule id: only the things that rule names.'),
  cursor: z.string().optional().describe('The cursor the end of a cut answer gives.'),
});

/** More matching units than this are counted by seat and kind instead of listed. An agent design value. */
export const MAX_UNIT_ROWS = 50;
/** The characters of a text a row quotes. An agent design value: the id leads to the whole text. */
export const TEXT_ROW_CHARS = 120;
const NARROW = 'narrow with kinds, seat, within, label_like or uses_of';
const RULE_KINDS: ReadonlySet<ThingKind> = new Set(['rule']);

/** One thing as the filters read it, its row made only once it is printed. */
interface Found {
  readonly id: string;
  readonly kind: FoundKind;
  readonly seats: readonly (Seat | 'wild')[] | null;
  readonly node: Node | null;
  /** What `label_like` searches, lower case. */
  readonly words: string;
  /** Null for a unit, which no line names. */
  readonly users: readonly User[] | null;
  readonly members: number;
  row(): string;
}

const nodeText = ({ hx, hy }: Node): string => `${hx},${hy}`;
const labelText = (label: string | undefined): string =>
  label === undefined ? '' : ` ${JSON.stringify(label)}`;

/** What tribute `id` asks: each good once with the amount its first line asks, in run order. The
 *  editor derives no price of its own; this reads the `addTributeGoods` lines the same way. */
function tributeAsks(index: ScriptIndex, id: TributeId): string {
  const asked = new Map<string, number>();
  for (const line of tributeLines(index, id).get('goods') ?? []) {
    const action = index.rule(line.rule)?.rule.actions[line.index];
    if (action?.kind !== 'addTributeGoods' || action.good === null || action.amount === null) continue;
    if (!asked.has(action.good)) asked.set(action.good, action.amount);
  }
  if (asked.size === 0) return 'asks nothing yet';
  return `asks ${[...asked].map(([good, amount]) => `${amount} ${good}`).join(', ')}`;
}

function unitWhat(unit: Unit): string {
  switch (unit.kind) {
    case 'person':
      return unit.noPeople === true ? 'no people' : `${unit.tribe} ${unit.job}`;
    case 'building':
      return `${unit.house} level ${unit.level}`;
    case 'animal':
      return unit.species;
    case 'vehicle':
      return `${unit.tribe} ${unit.vehicleType}`;
    case 'signpost':
      return 'signpost';
  }
}

interface Context {
  readonly reading: RuleReading;
  readonly scope: MapScopeModel;
  readonly main: Language;
  readonly languages: readonly Language[];
}

function places(context: Context, list: readonly Place[]): Found[] {
  const { reading } = context;
  return list.map((place) => {
    const users = scriptUsers(reading.index, place.id);
    const range = place.kind === 'point' ? '' : ` range ${place.range}`;
    return {
      id: place.id,
      kind: place.kind,
      seats: null,
      node: place,
      words: (place.label ?? '').toLowerCase(),
      users,
      members: 0,
      row: () =>
        `${reading.qualified(place.id)} ${place.kind}${labelText(place.label)} at ${nodeText(place)}${range}. ${usedByText(users, reading.qualified)}`,
    };
  });
}

function groups(context: Context, list: readonly Group[]): Found[] {
  const { reading, scope } = context;
  const members = groupMembers(scope.script.units);
  return list.map((group) => {
    const held = members.get(group.id) ?? [];
    const seats = [...new Set(held.map((unit) => unit.seat))];
    const users = scriptUsers(reading.index, group.id);
    const of = seats.length === 0 ? '' : ` of seat ${seats.join(', ')}`;
    const count = `${held.length} ${held.length === 1 ? 'member' : 'members'}${of}`;
    return {
      id: group.id,
      kind: 'group',
      seats,
      node: null,
      words: (group.label ?? '').toLowerCase(),
      users,
      members: held.length,
      row: () =>
        `${reading.qualified(group.id)} ${group.kind} group no. ${group.number}${labelText(group.label)}, ${count}. ${usedByText(users, reading.qualified)}`,
    };
  });
}

function units({ reading }: Context, list: readonly Unit[]): Found[] {
  return list.map((unit) => {
    const what = unitWhat(unit);
    const group =
      'group' in unit && unit.group !== undefined ? `, group ${reading.qualified(unit.group)}` : '';
    const seat = unit.seat === 'wild' ? 'wild' : `seat ${unit.seat}`;
    return {
      id: unit.id,
      kind: 'unit',
      seats: [unit.seat],
      node: unit,
      words: `${unit.label ?? ''} ${what}`.toLowerCase(),
      users: null,
      members: 0,
      row: () =>
        `${reading.qualified(unit.id)} ${unit.kind}${labelText(unit.label)} ${seat} ${what} at ${nodeText(unit)}${group}`,
    };
  });
}

function signals({ reading, scope }: Context): Found[] {
  return scope.script.signals.map((signal) => {
    const users = scriptUsers(reading.index, signal.id);
    const sent = [...signalLines(reading.index, signal.id).sentTo];
    const to = sent.length === 0 ? '' : `, sent to seat ${sent.join(', ')}`;
    return {
      id: signal.id,
      kind: 'signal',
      seats: null,
      node: null,
      words: (signal.label ?? '').toLowerCase(),
      users,
      members: 0,
      row: () =>
        `${reading.qualified(signal.id)} signal slot ${signal.slot}${labelText(signal.label)}${to}. ${usedByText(users, reading.qualified)}`,
    };
  });
}

function tributes({ reading, scope }: Context): Found[] {
  return scope.script.tributes.map((tribute) => {
    const users = scriptUsers(reading.index, tribute.id);
    return {
      id: tribute.id,
      kind: 'tribute',
      seats: null,
      node: null,
      words: (tribute.label ?? '').toLowerCase(),
      users,
      members: 0,
      row: () =>
        `${reading.qualified(tribute.id)} tribute slot ${tribute.slot}${labelText(tribute.label)}, ${tributeAsks(reading.index, tribute.id)}. ${usedByText(users, reading.qualified)}`,
    };
  });
}

function texts(context: Context): Found[] {
  const { reading, scope, main, languages } = context;
  const uses = textUses(scope);
  return Object.entries(scope.texts.texts).map(([id, text]) => {
    const users = textUsers(uses.get(id as TextId) ?? []);
    const written = writtenIn(text);
    const missing = languages.filter((language) => !written.includes(language));
    const read = readText(text, main);
    return {
      id,
      kind: 'text',
      seats: null,
      node: null,
      words: Object.values(text).join(' ').toLowerCase(),
      users,
      members: 0,
      row: () => {
        const quoted =
          read === undefined
            ? 'empty'
            : `${read.language} ${JSON.stringify(oneLine(read.words, TEXT_ROW_CHARS))}`;
        const lacks = missing.length === 0 ? '' : `; missing ${missing.join(', ')}`;
        return `${reading.qualified(id)} text ${quoted}${lacks}. ${usedByText(users, reading.qualified)}`;
      },
    };
  });
}

function pages({ reading, scope }: Context): Found[] {
  return scope.briefing.pages.map((page) => {
    const users = scriptUsers(reading.index, page.id);
    const form = 'layout' in page ? 'editor page' : 'converted page';
    return {
      id: page.id,
      kind: 'page',
      seats: null,
      node: null,
      words: page.label.toLowerCase(),
      users,
      members: 0,
      row: () =>
        `${reading.qualified(page.id)} page ${JSON.stringify(page.label)} (${form}). ${usedByText(users, reading.qualified)}`,
    };
  });
}

function allThings(context: Context, kinds: ReadonlySet<FoundKind>): Found[] {
  const { script } = context.scope;
  const found: Found[] = [];
  const wanted = (kind: FoundKind) => kinds.has(kind);
  found.push(
    ...places(
      context,
      script.places.filter((place) => wanted(place.kind)),
    ),
  );
  if (wanted('group')) found.push(...groups(context, script.groups));
  if (wanted('unit')) found.push(...units(context, script.units));
  if (wanted('signal')) found.push(...signals(context));
  if (wanted('tribute')) found.push(...tributes(context));
  if (wanted('text')) found.push(...texts(context));
  if (wanted('page')) found.push(...pages(context));
  return found;
}

/** Matching units counted by seat and what they are, most first within a seat. */
function unitCounts(list: readonly Found[], script: MapScopeModel['script']): readonly ListRow[] {
  const byId = new Map<string, Unit>(script.units.map((unit) => [unit.id, unit]));
  const counts = new Map<string, { seat: Seat | 'wild'; what: string; count: number }>();
  for (const found of list) {
    const unit = byId.get(found.id);
    if (unit === undefined) continue;
    const what = `${unit.kind} ${unitWhat(unit)}`;
    const key = `${unit.seat}\n${what}`;
    const entry = counts.get(key) ?? { seat: unit.seat, what, count: 0 };
    entry.count++;
    counts.set(key, entry);
  }
  const seatOrder = (seat: Seat | 'wild') => (seat === 'wild' ? Number.POSITIVE_INFINITY : seat);
  return [...counts.values()]
    .sort((a, b) => seatOrder(a.seat) - seatOrder(b.seat) || b.count - a.count || (a.what < b.what ? -1 : 1))
    .map(({ seat, what, count }) => ({
      text: `${seat === 'wild' ? 'wild' : `seat ${seat}`} ${what}: ${count}`,
    }));
}

/** `find_things`: places, groups, units, signals, tributes, texts and pages, filtered and paged. */
export function findThings(ports: AgentPorts, session: AgentSession, args: unknown): ToolReply {
  const parsed = parseArgs(FindThingsArgs, args);
  if (!parsed.ok) return parsed.reply;
  const { scope, kinds, seat, within, label_like: labelLike, unused, uses_of: usesOf, cursor } = parsed.args;
  const opened = openCall(ports, session, scope);
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model } = call.map;
  const documents = scopeOf(model, call.scope);
  const reading = ruleReading(ports, model, call.scope);
  const named =
    usesOf === undefined
      ? null
      : knownIds([usesOf], call.scope, scopeIds(documents), reading.qualified, RULE_KINDS);
  const page = readCursor(cursor, model.generation);
  const refusals = [
    ...(named === null || named.ok ? [] : named.refusals),
    ...(page.ok ? [] : [page.refusal]),
  ];
  if (refusals.length > 0 || !page.ok)
    return answered(call, ['Nothing was read.', ...refusals].join('\n'), true);

  const context: Context = {
    reading,
    scope: documents,
    main: model.meta.language,
    languages: mapLanguages(model),
  };
  let found = allThings(context, new Set(kinds ?? FOUND_KINDS));
  if (named?.ok) {
    // `knownIds` let only a rule's id through.
    const ids = new Set(named.ids.flatMap((rule) => reading.index.namedBy(rule as RuleId)));
    found = found.filter((thing) => ids.has(thing.id));
  }
  if (seat !== undefined) found = found.filter((thing) => thing.seats?.includes(seat) === true);
  if (within !== undefined) {
    const centre = nodeOf(within.node);
    found = found.filter(
      (thing) =>
        thing.node !== null &&
        hexDistanceBetween(centre.hx, centre.hy, thing.node.hx, thing.node.hy) <= within.distance,
    );
  }
  if (labelLike !== undefined) {
    const part = labelLike.toLowerCase();
    found = found.filter((thing) => thing.words.includes(part));
  }
  if (unused === true)
    found = found.filter((thing) => thing.users !== null && thing.users.length === 0 && thing.members === 0);

  const unitCount = found.filter((thing) => thing.kind === 'unit').length;
  const counting = unitCount > MAX_UNIT_ROWS;
  const before = [`${found.length} ${found.length === 1 ? 'thing matches' : 'things match'}.`];
  if (counting)
    before.push(
      `${unitCount} units match, more than ${MAX_UNIT_ROWS}: they are counted by seat and kind below. Narrow with seat, within or label_like to list them one per row.`,
    );
  if (found.length === 0) return answered(call, before.join('\n'));
  const rows: ListRow[] = [];
  let counted = false;
  for (const thing of found) {
    if (thing.kind !== 'unit' || !counting) {
      rows.push({
        get text() {
          return thing.row();
        },
      });
    } else if (!counted) {
      counted = true;
      rows.push(
        ...unitCounts(
          found.filter((each) => each.kind === 'unit'),
          documents.script,
        ),
      );
    }
  }
  const list = listPage(rowsOf(rows), {
    offset: page.offset,
    rev: model.generation,
    changedSince: page.changedSince,
    room: listRoom(call, before),
    narrow: NARROW,
  });
  return answered(call, [...before, list.text].join('\n'));
}
