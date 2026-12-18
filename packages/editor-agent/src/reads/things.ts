import { hexDistanceBetween, type Seat, type SubMapId } from '@open-northland/data';
import { type MapModel, type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import type { RuleId, Unit } from '@open-northland/map-format';
import { z } from 'zod';
import { cursorKey, type ListRow, listPage, readCursor, rowsOf } from '../budget/index.js';
import { openCall, refusalLine, refusedOnMap, type ToolReply } from '../call/index.js';
import type { AgentPorts } from '../ports/index.js';
import { type RuleReading, ruleReading } from '../script/index.js';
import { type AgentSession, qualifiedId } from '../session/index.js';
import { mapLanguages } from '../words/index.js';
import { filled, type Node, NodeArg, nodeOf, parseArgs } from './args.js';
import { files } from './file-rows.js';
import { knownIds, scopeIds, type ThingKind } from './ids.js';
import { answered, listRoom } from './reply.js';
import {
  buttons,
  counters,
  FOUND_KINDS,
  type Found,
  type FoundKind,
  groups,
  pages,
  places,
  questions,
  signals,
  type ThingContext,
  texts,
  tributes,
  units,
  unitWhat,
} from './thing-rows.js';

export { FOUND_KINDS, type FoundKind, TEXT_ROW_CHARS } from './thing-rows.js';

const SEAT_FORMS = 'a seat is a number from 0, or "wild" for wild animals';
const BLOCKS_FORMS = 'blocks are a list of block indexes, [145], or a range, {"from": 140, "to": 150}';
const SeatFilter = z.union([z.number().int().min(0), z.literal('wild')], { error: SEAT_FORMS });
const BlocksFilter = z.union(
  [
    z.array(z.number().int().min(0)),
    z.strictObject({ from: z.number().int().min(0), to: z.number().int().min(0) }),
  ],
  { error: BLOCKS_FORMS },
);

export const FindThingsArgs = z.strictObject({
  scope: z.string().optional(),
  ids: z.array(z.string()).optional(),
  kinds: z.array(z.enum(FOUND_KINDS)).optional(),
  seat: SeatFilter.optional(),
  within: z
    .strictObject({ node: NodeArg, distance: z.number().int().min(0) })
    .optional()
    .describe('within distance hexes of node'),
  label_like: z.string().optional().describe('part of a label or name'),
  text_like: z.string().optional().describe('part of a text, any language'),
  unused: z.boolean().optional().describe('things nothing names'),
  uses_of: z.string().optional().describe('things a rule names'),
  detail: z.enum(['row', 'full', 'json']).optional(),
  blocks: BlocksFilter.optional(),
  language: z.string().optional().describe('default the main one; "all"'),
  cursor: z.string().optional(),
});

/** How a client lists the filters whose union tells an agent less than its form does. */
export const THINGS_FORMS: ReadonlyMap<z.ZodType, Readonly<Record<string, unknown>>> = new Map<
  z.ZodType,
  Readonly<Record<string, unknown>>
>([
  [SeatFilter, { description: 'a seat or "wild"' }],
  [BlocksFilter, { description: 'a page\'s blocks: [145] or {"from": 140, "to": 150}' }],
]);

/** More matching units than this are counted by seat and kind instead of listed. An agent design value. */
export const MAX_UNIT_ROWS = 50;
const NARROW = 'narrow with ids, kinds, seat, within, label_like, text_like or uses_of';
/** Every language, as `language` names them. */
const ALL_LANGUAGES = 'all';
/** The kinds whose words `text_like` searches. */
const BODY_KINDS: ReadonlySet<FoundKind> = new Set(['text', 'page']);
/** The characters an excerpt shows on each side of a match, and the most languages a match row
 *  quotes. Agent design values. */
const EXCERPT_SIDE_CHARS = 40;
const MAX_EXCERPTS = 3;
const CLIPPED = '…';
const RULE_KINDS: ReadonlySet<ThingKind> = new Set(['rule']);
const THING_KINDS: ReadonlySet<ThingKind> = new Set(FOUND_KINDS);

function allThings(
  context: ThingContext,
  kinds: ReadonlySet<FoundKind>,
  map: MapModel,
  scope: SubMapId | null,
): Found[] {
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
  if (wanted('counter')) found.push(...counters(context));
  if (wanted('button')) found.push(...buttons(context));
  if (wanted('question')) found.push(...questions(context));
  if (wanted('text')) found.push(...texts(context));
  if (wanted('page')) found.push(...pages(context));
  if (wanted('file')) found.push(...files(map, scope));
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

/** The map's own texts by what they are, in the main language: what a text record may repeat. */
function metaTexts(model: MapModel): ReadonlyMap<string, string> {
  const { meta } = model;
  const main = meta.language;
  const fields: [string, Readonly<Record<string, string | undefined>> | undefined][] = [
    ["the map's title", meta.title],
    ["the map's description", meta.description],
    ...meta.subMaps.flatMap((subMap): [string, typeof meta.title | undefined][] => [
      [`sub-map ${subMap.id}'s title`, subMap.title],
      [`sub-map ${subMap.id}'s description`, subMap.description],
    ]),
  ];
  return new Map(
    fields.flatMap(([what, words]) => {
      const read = words?.[main]?.trim();
      return read === undefined || read === '' ? [] : [[what, read] as const];
    }),
  );
}

type BlocksWritten = z.infer<typeof FindThingsArgs>['blocks'];

/** Whether `written` names a block index: one of a list, or one of a range both ends included. */
function blocksOf(written: BlocksWritten): ((index: number) => boolean) | null {
  if (written === undefined) return null;
  if (Array.isArray(written)) {
    const listed = new Set(written);
    return (index) => listed.has(index);
  }
  const first = Math.min(written.from, written.to);
  const last = Math.max(written.from, written.to);
  return (index) => index >= first && index <= last;
}

/** `…the gods of Walhalla…`: `words` around the match at `at`, of `length` characters. */
function excerpt(words: string, at: number, length: number): string {
  const from = Math.max(0, at - EXCERPT_SIDE_CHARS);
  const to = Math.min(words.length, at + length + EXCERPT_SIDE_CHARS);
  const flat = words.slice(from, to).replace(/\s+/g, ' ');
  return `${from > 0 ? CLIPPED : ''}${flat}${to < words.length ? CLIPPED : ''}`;
}

/** The row of a thing whose words hold `part` (lower case): each language it is found in with an
 *  excerpt, and the text holding it where that is not the thing itself; null where none holds it. */
function matchRow(thing: Found, part: string, reading: RuleReading): string | null {
  if (thing.kind === 'page') return blockMatches(thing, part, reading);
  const found = thing.bodies().flatMap((body) => {
    const at = body.words.toLowerCase().indexOf(part);
    if (at < 0) return [];
    const inText = body.text === undefined ? '' : ` in ${reading.qualified(body.text)}`;
    return [`${body.language}${inText} ${JSON.stringify(excerpt(body.words, at, part.length))}`];
  });
  if (found.length === 0) return null;
  const rest = found.length - MAX_EXCERPTS;
  const more = rest > 0 ? ` (+${rest} more)` : '';
  return `${reading.qualified(thing.id)} ${thing.kind}: ${found.slice(0, MAX_EXCERPTS).join('; ')}${more}`;
}

/** A page's blocks whose words hold `part`, a row each: the block's index, language, text and its exact
 *  words as JSON, which a page patch takes as its expect. */
function blockMatches(page: Found, part: string, reading: RuleReading): string | null {
  const rows = page.bodies().flatMap((body) => {
    if (!body.words.toLowerCase().includes(part)) return [];
    const inText = body.text === undefined ? '' : ` (text ${reading.qualified(body.text)})`;
    return [
      `${reading.qualified(page.id)} block ${body.block ?? 0}${inText} ${body.language}: ${JSON.stringify(body.words)}`,
    ];
  });
  return rows.length === 0 ? null : rows.join('\n');
}

/** `find_things`: places, groups, units, signals, tributes, counters, buttons, questions, texts, pages and the map's files,
 *  filtered and paged. */
export function findThings(ports: AgentPorts, session: AgentSession, args: unknown): ToolReply {
  const parsed = parseArgs(FindThingsArgs, args, ['filters']);
  if (!parsed.ok) return refusedOnMap(ports, session, parsed.reply.text);
  const {
    scope,
    seat,
    within,
    label_like: labelLike,
    text_like: textLike,
    unused,
    uses_of: usesOf,
    language,
    cursor,
    blocks,
  } = parsed.args;
  const written = filled(parsed.args.ids);
  const kinds = filled(parsed.args.kinds);
  const opened = openCall(ports, session, scope, 'read');
  if (!opened.ok) return opened.reply;
  const { call } = opened;
  const { model } = call.map;
  const documents = scopeOf(model, call.scope);
  const reading = ruleReading(ports, model, call.scope);
  const ids = new Map<string, ThingKind>([
    ...scopeIds(documents, model.main.script),
    ...model.meta.assets.map((asset) => [asset.id, 'file'] as const),
  ]);
  const idContext = { map: model, scope: call.scope, ids, qualified: reading.qualified };
  const named = usesOf === undefined ? null : knownIds([usesOf], idContext, RULE_KINDS);
  const picked = written === undefined ? null : knownIds(written, idContext, THING_KINDS);
  const languages = mapLanguages(model);
  const asked = language === undefined || language === ALL_LANGUAGES ? null : language;
  const shown = asked === null ? undefined : languages.find((each) => each === asked);
  const key = cursorKey('find_things', parsed.args);
  const page = readCursor(cursor, call.start.rev, key);
  const refusals = [
    ...(named === null || named.ok ? [] : named.refusals),
    ...(picked === null || picked.ok ? [] : picked.refusals),
    ...(asked !== null && shown === undefined
      ? [
          refusalLine(
            'unknownLanguage',
            `language "${asked}" is none of this map's: ${languages.join(', ')}, or "${ALL_LANGUAGES}".`,
          ),
        ]
      : []),
    ...(page.ok ? [] : [page.refusal]),
  ];
  if (refusals.length > 0 || !page.ok)
    return answered(call, ['Nothing was read.', ...refusals].join('\n'), true);

  const context: ThingContext = {
    reading,
    shared: model.main.script.sharedCounters ?? [],
    mainId: (id) => qualifiedId(model, null, id),
    assets: model.meta.assets,
    scope: documents,
    main: model.meta.language,
    languages,
    language: language === ALL_LANGUAGES ? ALL_LANGUAGES : (shown ?? model.meta.language),
    metaTexts: metaTexts(model),
    blocks: blocksOf(blocks),
  };
  const wantedKinds = (kinds ?? FOUND_KINDS).filter((kind) => textLike === undefined || BODY_KINDS.has(kind));
  let found = allThings(context, new Set(wantedKinds), model, call.scope);
  if (picked?.ok) {
    const wanted = new Set(picked.ids);
    found = found.filter((thing) => wanted.has(thing.id));
  }
  if (named?.ok) {
    // `knownIds` let only a rule's id through.
    const things = new Set(named.ids.flatMap((rule) => reading.index.namedBy(rule as RuleId)));
    const rules = new Set(named.ids);
    found = found.filter(
      (thing) => things.has(thing.id) || thing.playedBy?.some((rule) => rules.has(rule)) === true,
    );
  }
  if (seat !== undefined) found = found.filter((thing) => thing.seats?.includes(seat) === true);
  const notes: string[] = [];
  if (within !== undefined) {
    const centre = nodeOf(within.node);
    const near = (node: Node) =>
      hexDistanceBetween(centre.hx, centre.hy, node.hx, node.hy) <= within.distance;
    const placeless = [
      ...new Set(
        found
          .filter((thing) => thing.node === null && thing.memberNodes === undefined)
          .map((thing) => thing.kind),
      ),
    ];
    if (kinds !== undefined && placeless.length > 0)
      notes.push(`within left out every ${placeless.join(', ')}: they stand nowhere on the map.`);
    found = found.filter((thing) =>
      thing.node !== null ? near(thing.node) : (thing.memberNodes?.some(near) ?? false),
    );
  }
  if (labelLike !== undefined) {
    const part = labelLike.toLowerCase();
    found = found.filter((thing) => thing.words.includes(part));
  }
  if (unused === true)
    found = found.filter((thing) => thing.users !== null && thing.users.length === 0 && thing.members === 0);
  if (textLike !== undefined) {
    const part = textLike.toLowerCase();
    const matched = found.flatMap((thing) => {
      const row = matchRow(thing, part, reading);
      return row === null ? [] : [{ thing, row }];
    });
    const count = matched.length === 1 ? '1 text or page holds' : `${matched.length} texts and pages hold`;
    const before = [`${count} ${JSON.stringify(textLike)}. Read one whole with ids and detail "full".`];
    if (matched.length === 0) return answered(call, before.join('\n'));
    const list = listPage(rowsOf(matched.map(({ row }) => ({ text: row }))), {
      offset: page.offset,
      rev: call.start.rev,
      key,
      changedSince: page.changedSince,
      room: listRoom(call, before),
      narrow: NARROW,
    });
    return answered(call, [...before, list.text].join('\n'));
  }

  const detail = parsed.args.detail ?? (blocks === undefined ? 'row' : 'full');
  const full = detail !== 'row';
  const unitCount = found.filter((thing) => thing.kind === 'unit').length;
  const counting = unitCount > MAX_UNIT_ROWS;
  const before = [`${found.length} ${found.length === 1 ? 'thing matches' : 'things match'}.`, ...notes];
  if (context.language !== ALL_LANGUAGES && context.language !== context.main)
    before.push(`Texts read in ${context.language}; a row in another language names it.`);
  // A later page's call holds a cursor, so its first page already said how the units are shown.
  if (counting && page.offset === 0)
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
    } else if (detail === 'json' && thing.json() !== null) {
      rows.push({ text: `${thing.row()}\n${thing.json() ?? ''}` });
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
