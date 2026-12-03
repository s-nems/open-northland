import { hexDistanceBetween, type Seat } from '@open-northland/data';
import { type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import type { RuleId, Unit } from '@open-northland/map-format';
import { z } from 'zod';
import { cursorKey, type ListRow, listPage, readCursor, rowsOf } from '../budget/index.js';
import { openCall, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { ruleReading } from '../script/index.js';
import type { AgentSession } from '../session/index.js';
import { mapLanguages } from '../words/index.js';
import { NodeArg, nodeOf, parseArgs } from './args.js';
import { knownIds, scopeIds, type ThingKind } from './ids.js';
import { answered, listRoom } from './reply.js';
import {
  FOUND_KINDS,
  type Found,
  type FoundKind,
  groups,
  pages,
  places,
  signals,
  type ThingContext,
  texts,
  tributes,
  units,
  unitWhat,
} from './thing-rows.js';

export { FOUND_KINDS, type FoundKind, TEXT_ROW_CHARS } from './thing-rows.js';

export const FindThingsArgs = z.strictObject({
  scope: z.string().optional().describe('"main" or a sub-map id; required on a map with sub-maps.'),
  ids: z.array(z.string()).optional().describe('Only these things.'),
  kinds: z.array(z.enum(FOUND_KINDS)).optional().describe('Only these kinds; all when left out.'),
  seat: z
    .union([z.number().int().min(0), z.literal('wild')])
    .optional()
    .describe('Only units of this seat and groups with a member of it.'),
  within: z
    .strictObject({ node: NodeArg, distance: z.number().int().min(0) })
    .optional()
    .describe('Only places and units at most `distance` hexes from `node`.'),
  label_like: z.string().optional().describe('Part of a label, name or text, case ignored.'),
  unused: z.boolean().optional().describe('true: only things nothing names (a group also without members).'),
  uses_of: z.string().optional().describe('A rule id: only the things that rule names.'),
  detail: z.enum(['row', 'full']).optional().describe('"full": what a row leaves out. Default "row".'),
  cursor: z.string().optional().describe('The cursor the end of a cut answer gives.'),
});

/** More matching units than this are counted by seat and kind instead of listed. An agent design value. */
export const MAX_UNIT_ROWS = 50;
const NARROW = 'narrow with ids, kinds, seat, within, label_like or uses_of';
const RULE_KINDS: ReadonlySet<ThingKind> = new Set(['rule']);
const THING_KINDS: ReadonlySet<ThingKind> = new Set(FOUND_KINDS);

function allThings(context: ThingContext, kinds: ReadonlySet<FoundKind>): Found[] {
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
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const {
    scope,
    ids,
    kinds,
    seat,
    within,
    label_like: labelLike,
    unused,
    uses_of: usesOf,
    cursor,
  } = parsed.args;
  const opened = openCall(ports, session, scope);
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model } = call.map;
  const documents = scopeOf(model, call.scope);
  const reading = ruleReading(ports, model, call.scope);
  const known = scopeIds(documents);
  const named =
    usesOf === undefined ? null : knownIds([usesOf], call.scope, known, reading.qualified, RULE_KINDS);
  const picked = ids === undefined ? null : knownIds(ids, call.scope, known, reading.qualified, THING_KINDS);
  const key = cursorKey('find_things', parsed.args);
  const page = readCursor(cursor, call.start.rev, key);
  const refusals = [
    ...(named === null || named.ok ? [] : named.refusals),
    ...(picked === null || picked.ok ? [] : picked.refusals),
    ...(page.ok ? [] : [page.refusal]),
  ];
  if (refusals.length > 0 || !page.ok)
    return answered(call, ['Nothing was read.', ...refusals].join('\n'), true);

  const context: ThingContext = {
    reading,
    scope: documents,
    main: model.meta.language,
    languages: mapLanguages(model),
  };
  let found = allThings(context, new Set(kinds ?? FOUND_KINDS));
  if (picked?.ok) {
    const wanted = new Set(picked.ids);
    found = found.filter((thing) => wanted.has(thing.id));
  }
  if (named?.ok) {
    // `knownIds` let only a rule's id through.
    const things = new Set(named.ids.flatMap((rule) => reading.index.namedBy(rule as RuleId)));
    found = found.filter((thing) => things.has(thing.id));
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

  const full = parsed.args.detail === 'full';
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
    if (thing.kind === 'unit' && counting) {
      if (!counted)
        rows.push(
          ...unitCounts(
            found.filter((each) => each.kind === 'unit'),
            documents.script,
          ),
        );
      counted = true;
    } else if (full) {
      const { head, rows: under } = thing.full();
      if (under.length === 0) rows.push({ text: head });
      else rows.push(...under.map((text) => ({ heading: head, text })));
    } else {
      rows.push({
        get text() {
          return thing.row();
        },
      });
    }
  }
  const list = listPage(rowsOf(rows), {
    offset: page.offset,
    rev: call.start.rev,
    key,
    changedSince: page.changedSince,
    room: listRoom(call, before),
    narrow: NARROW,
  });
  return answered(call, [...before, list.text].join('\n'));
}
