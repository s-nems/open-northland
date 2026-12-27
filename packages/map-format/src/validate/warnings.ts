import { HALF_CELLS_PER_CELL, mapHoldsNode } from '@open-northland/data';
import type { MapDocuments } from '../files.js';
import { listedForMultiplayer } from '../meta.js';
import { computerSeats } from '../script/computer.js';
import type { ScriptDocument } from '../script/document.js';
import { SEAT_VALUES } from '../script/line-values.js';
import { holdsPress, holdsTime, storedIn } from '../script/lines.js';
import { isPointOrArea, placeNodes } from '../script/places.js';
import { perSeatIds, THIS_SEAT } from '../script/seats.js';
import type { DecodedTerrain } from '../terrain/decoded.js';
import { type ContentNameIndex, LAID_OBJECT } from './content.js';
import {
  type FindingDocument,
  type FindingPath,
  Findings,
  type MapWarning,
  type WarningId,
  warning,
} from './findings.js';
import { forEachRuleLine } from './lines.js';
import { assetReferences } from './references.js';
import type { ScopeIds, ValidatedScope } from './scope.js';

const META: FindingDocument = { document: 'meta', subMap: null };

/**
 * What the map loads with and its author may want to look at. Warnings never stop a load, and they
 * are found whether or not a later stage refuses the map.
 */
export function mapWarnings(
  map: MapDocuments,
  scopes: readonly ValidatedScope[],
  index: ContentNameIndex,
): Findings<MapWarning> {
  const warnings = new Findings<MapWarning>();
  const { meta } = map;
  const { language } = meta;
  const original = meta.origin.kind === 'original';

  const text = (path: FindingPath, value: Readonly<Partial<Record<string, string>>> | undefined) => {
    if (value !== undefined && value[language] === undefined) {
      warnings.push(warning('meta.missingMainLanguage', META, path, { language }));
    }
  };
  text(['title'], meta.title);
  text(['description'], meta.description);
  text(['listing', 'mode', 'title'], meta.listing.mode?.title);
  text(['listing', 'mode', 'description'], meta.listing.mode?.description);
  for (const [at, subMap] of meta.subMaps.entries()) {
    text(['subMaps', at, 'title'], subMap.title);
    text(['subMaps', at, 'description'], subMap.description);
  }

  const referenced = new Set(assetReferences(map, scopes).map((reference) => reference.id));
  for (const [at, asset] of meta.assets.entries()) {
    if (!referenced.has(asset.id)) {
      warnings.push(warning('meta.unreferencedAsset', META, ['assets', at], { asset: asset.id }));
    }
  }
  for (const scope of scopes) {
    const { subMap, documents, ids } = scope;
    const { terrain, script, texts } = documents;
    const ground: FindingDocument = { document: 'terrain', subMap };
    const unknown = (
      id: Extract<WarningId, `terrain.${string}`>,
      path: FindingPath,
      names: readonly string[],
      known: ReadonlySet<string>,
    ) => {
      for (const [at, name] of names.entries()) {
        if (!known.has(name)) warnings.push(warning(id, ground, [...path, at], { name }));
      }
    };
    unknown('terrain.unknownMaterial', ['materials', 'names'], terrain.materials.names, index.materials);
    unknown(
      'terrain.unknownTransition',
      ['transitions', 'names'],
      terrain.transitions.names,
      index.transitions,
    );
    // On any other map an unknown pattern or object type a lane uses is a content name the game refuses.
    if (original) {
      unknown('terrain.unknownPattern', ['ground', 'names'], terrain.ground.names, index.patterns);
      unknown('terrain.unknownObjectType', ['objects', 'names'], terrain.objects.names, index.landscape);
    } else chestWarnings(terrain, script, subMap, index, warnings);

    for (const [id, record] of Object.entries(texts.texts)) {
      if (record[language] === undefined) {
        const at: FindingDocument = { document: 'texts', subMap };
        warnings.push(warning('texts.missingMainLanguage', at, ['texts', id], { id, language }));
      }
    }
    const multiplayer = subMap === null && listedForMultiplayer(meta.listing.types);
    scriptWarnings(script, ids, { document: 'script', subMap }, terrain, multiplayer, warnings);
  }
  return warnings;
}

/**
 * The closed chests of a scope that name no contents, laid by the terrain or by a `placeObject` line:
 * each opens to what its number names, nothing for one the chest table lacks, as the conversion of an
 * original keeps it. Looked for on every map but a converted original, which no author edits.
 */
function chestWarnings(
  { width, objects }: DecodedTerrain,
  script: ScriptDocument,
  subMap: string | null,
  index: ContentNameIndex,
  warnings: Findings<MapWarning>,
): void {
  const ground: FindingDocument = { document: 'terrain', subMap };
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const named = new Set(objects.chests.map(({ hx, hy }) => hy * nodeWidth + hx));
  const chestTypes = objects.names.map((name) => index.chests.has(name));
  for (let i = 0; i < objects.nodes.length; i++) {
    const type = objects.types[i] ?? 0;
    const name = objects.names[type];
    if (name === undefined || chestTypes[type] !== true || named.has(objects.nodes[i] ?? 0)) continue;
    warnings.push(warning('terrain.chestWithoutContents', ground, ['objects', 'nodes', i], { name }));
  }
  const rules: FindingDocument = { document: 'script', subMap };
  forEachRuleLine(script, ({ path, line }) => {
    // A line of size 0 clears its point and lays nothing.
    const name = line.kind === 'placeObject' && line.size !== 0 ? line[LAID_OBJECT] : null;
    if (name !== null && index.chests.has(name))
      warnings.push(warning('script.chestWithoutContents', rules, [...path, LAID_OBJECT], { name }));
  });
}

function scriptWarnings(
  script: ScriptDocument,
  ids: ScopeIds,
  at: FindingDocument,
  size: { readonly width: number; readonly height: number },
  multiplayer: boolean,
  warnings: Findings<MapWarning>,
): void {
  const unlisted = new Set<number>();
  /** Warns once per seat the roster lacks, at the first place that names it. */
  const seat = (path: FindingPath, value: unknown) => {
    if (typeof value !== 'number' || ids.seats.has(value) || unlisted.has(value)) return;
    unlisted.add(value);
    warnings.push(warning('script.unlistedSeat', at, path, { seat: value }));
  };
  for (const [row, offer] of (script.lobby?.offers ?? []).entries())
    seat(['lobby', 'offers', row, 'seat'], offer.seat);
  for (const [row, hidden] of (script.lobby?.hidden ?? []).entries()) seat(['lobby', 'hidden', row], hidden);
  for (const [row, relation] of script.relations.entries()) {
    seat(['relations', row, 'from'], relation.from);
    seat(['relations', row, 'to'], relation.to);
  }
  for (const [row, flag] of script.relationFlags.entries()) {
    seat(['relationFlags', row, 'a'], flag.a);
    seat(['relationFlags', row, 'b'], flag.b);
  }
  if (!multiplayer && script.victory.length > 0) {
    warnings.push(warning('script.victoryOffMultiplayer', at, ['victory'], {}));
  }
  for (const [row, place] of script.places.entries()) {
    // A place that follows a group never stands on its own node.
    const follows = isPointOrArea(place) && place.follows !== undefined;
    const nodes = isPointOrArea(place) ? (place.seatNodes ?? []) : [];
    if (!follows && placeNodes(place).some(({ hx, hy }) => !mapHoldsNode(size, hx, hy))) {
      warnings.push(warning('script.placeOffMap', at, ['places', row], { id: place.id }));
    }
    for (const [node, own] of nodes.entries()) seat(['places', row, 'seatNodes', node, 'seat'], own.seat);
  }
  for (const [row, unit] of script.units.entries()) seat(['units', row, 'seat'], unit.seat);
  for (const [row, paper] of script.start.papers.entries())
    seat(['start', 'papers', row, 'seat'], paper.seat);
  for (const [row, ban] of script.start.bans.entries()) seat(['start', 'bans', row, 'seat'], ban.seat);

  // What tells one run of a rule for several seats from another: a thing each seat has one of, and
  // a rule for each seat, which a run reads as its own seat's.
  const own = perSeatIds(script);
  const seatRules = new Set<string>();
  for (const { rules } of script.folders)
    for (const rule of rules) if (rule.seats !== undefined) seatRules.add(rule.id);
  for (const id of seatRules) own.add(id);
  const namesOwn = (value: unknown): boolean =>
    value === THIS_SEAT ||
    (typeof value === 'string' && own.has(value)) ||
    (Array.isArray(value) && value.some((held) => typeof held === 'string' && own.has(held)));
  /** The rules for each seat with a line that differs by seat, as folder and rule index. */
  const differing = new Set<string>();
  /** The rules for each seat a line of one names, so each run is switched and timed for its seat. */
  const namedBySeat = new Set<string>();

  forEachRuleLine(script, ({ path, line, fields, players }) => {
    for (const field of fields) {
      const value = storedIn(line, field);
      const fieldPath = [...path, field.name];
      if (SEAT_VALUES.has(field.value)) seat(fieldPath, value);
      if (players === undefined) continue;
      if (namesOwn(value)) differing.add(`${path[1]}/${path[3]}`);
      for (const held of Array.isArray(value) ? value : [value])
        if (typeof held === 'string' && seatRules.has(held)) namedBySeat.add(held);
    }
    if (line.kind === 'switchOnRandomRules' && line.count !== null && line.rules !== null) {
      const params = { count: line.count, rules: line.rules.length };
      if (params.count > params.rules)
        warnings.push(warning('script.randomCountPastRules', at, [...path, 'count'], params));
    }
  });
  for (const [folderAt, folder] of script.folders.entries()) {
    for (const [ruleAt, rule] of folder.rules.entries()) {
      for (const [row, player] of (rule.seats ?? []).entries())
        seat(['folders', folderAt, 'rules', ruleAt, 'seats', row], player);
      const alike =
        (rule.seats?.length ?? 0) > 1 &&
        rule.actions.length > 0 &&
        !differing.has(`${folderAt}/${ruleAt}`) &&
        !namedBySeat.has(rule.id) &&
        rule.objectiveSeat !== THIS_SEAT &&
        !namesOwn(rule.objectiveCounter);
      if (alike)
        warnings.push(
          warning('script.seatRunsAlike', at, ['folders', folderAt, 'rules', ruleAt, 'seats'], {
            id: rule.id,
          }),
        );
      if (rule.repeat !== true || holdsTime(rule.conditions) || holdsPress(rule.conditions)) continue;
      warnings.push(
        warning('script.repeatWithoutTime', at, ['folders', folderAt, 'rules', ruleAt], { id: rule.id }),
      );
    }
  }
  for (const [row, computer] of script.computer.entries()) {
    seat(['computer', row, 'seat'], computer.seat);
    for (const { path, value } of computerSeats(computer)) seat(['computer', row, ...path], value);
  }
}
