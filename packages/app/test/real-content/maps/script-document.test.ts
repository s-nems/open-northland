import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type AuthoredJoinRows,
  BUILDING_KIND,
  contentJoins,
  HALF_CELLS_PER_CELL,
} from '@open-northland/data';
import type { MetaDocument, ScriptDocument, Unit } from '@open-northland/data/map-format';
import { actionRows, readEnding, repeatTimes, scriptIndex } from '@open-northland/editor/rules';
import { conversionTables, type ScriptLiftReport } from '@open-northland/map-import';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveAuthoredPlacements } from '../../../src/game/world/authored-placements.js';
import { conversionViewUnderTest, hasRealIr, mapIds, mapsDir, rawIrUnderTest } from '../helpers.js';
import { liftedScript, servedScript, servedTextDocuments } from './served-documents.js';

/**
 * Every script of the content lifted into the v1 script document over the same run's IR. The counts
 * are those of the shipped corpus: 179 maps, 7,234 rules, 44,418 lines. The terrain corpus test
 * holds what needs a map's decoded terrain: the format's stages and the save in the editor.
 */

/** Lifting and reading every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;

interface LiftedMap {
  readonly id: string;
  readonly cells: { readonly width: number; readonly height: number };
  readonly meta: MetaDocument;
  readonly script: ScriptDocument;
  readonly report: ScriptLiftReport;
}

type Tally = Record<string, number>;

function bump(tally: Tally, key: string, count = 1): void {
  tally[key] = (tally[key] ?? 0) + count;
}

/** The sum of one part of every map's lift report, by reason. */
function total(maps: readonly LiftedMap[], part: keyof ScriptLiftReport): Tally {
  const sums: Tally = {};
  for (const { report } of maps)
    for (const [reason, count] of Object.entries(report[part])) bump(sums, reason, count);
  return sums;
}

const rulesOf = (script: ScriptDocument) => script.folders.flatMap((folder) => folder.rules);
const linesOf = (script: ScriptDocument) =>
  rulesOf(script).flatMap((rule) => [...rule.conditions, ...rule.actions]);

type UnitOf<Kind extends Unit['kind']> = Extract<Unit, { kind: Kind }>;

/** The rows the comparison joins a lifted name back through. */
type JoinRows = AuthoredJoinRows & {
  readonly jobExperience: readonly { readonly typeId: number; readonly id: string }[];
};

/**
 * Where a lifted map's units differ from the placements the world build makes of the same served
 * script: per kind, the first unit that is another record, node, owner or group number, or has
 * another stock, home, workplace, vehicle seat or experience; and the family links by their nodes.
 */
function placementDifferences(map: LiftedMap, rows: JoinRows): string[] {
  const entities = servedScript(map.id)?.entities;
  if (entities === undefined) return map.script.units.length === 0 ? [] : [`${map.id}: units of no source`];
  const joins = contentJoins(rows);
  const lattice = {
    width: map.cells.width * HALF_CELLS_PER_CELL,
    height: map.cells.height * HALF_CELLS_PER_CELL,
  };
  const { placements, familyLinks } = resolveAuthoredPlacements(entities, rows, lattice);
  const numberOf = new Map<string, number>(map.script.groups.map((group) => [group.id, group.number]));
  const units = <Kind extends Unit['kind']>(kind: Kind) =>
    map.script.units.filter((unit): unit is UnitOf<Kind> => unit.kind === kind);
  const owner = (seat: number | 'wild') => (seat === 'wild' ? undefined : seat);
  const group = (id: string | undefined) => (id === undefined ? undefined : numberOf.get(id));
  const nodeOf = new Map<string, Unit>(map.script.units.map((unit) => [unit.id, unit]));
  const at = (id: string | undefined) => {
    const unit = id === undefined ? undefined : nodeOf.get(id);
    return unit === undefined ? undefined : `${unit.hx},${unit.hy}`;
  };
  const spot = (node: { readonly x: number; readonly y: number } | undefined) =>
    node === undefined ? undefined : `${node.x},${node.y}`;
  /** Goods by type id with their amounts summed, as the lift stores one entry per good. */
  const stocked = (goods: readonly (readonly [number | undefined, number])[]) => {
    const sums = new Map<number | undefined, number>();
    for (const [good, amount] of goods) sums.set(good, (sums.get(good) ?? 0) + amount);
    return [...sums].map(([good, amount]) => `${good}x${amount}`).join('+');
  };
  const stockOf = (unit: UnitOf<'building'> | UnitOf<'vehicle'>) =>
    stocked((unit.stock ?? []).map(({ good, count }) => [joins.good(good), count]));
  const trackOf = new Map(rows.jobExperience.map((track) => [track.id, track.typeId]));
  /** The first home and the first other building a person is attached to, as the world build picks. */
  const attached = (unit: UnitOf<'person'>, home: boolean) =>
    at(
      (unit.attachedTo ?? []).find((id) => {
        const building = nodeOf.get(id);
        const hit =
          building?.kind === 'building' ? joins.buildingBob(building.house, building.level) : undefined;
        const kind = hit === undefined ? undefined : joins.buildingKind(hit.typeId);
        return kind !== undefined && (kind === BUILDING_KIND.home) === home;
      }),
    );
  const placed = <Kind extends (typeof placements)[number]['kind']>(kind: Kind) =>
    placements.filter(
      (row): row is Extract<(typeof placements)[number], { kind: Kind }> => row.kind === kind,
    );

  const lifted = {
    building: units('building').map((unit) => {
      const hit = joins.buildingBob(unit.house, unit.level);
      return [
        hit?.typeId,
        hit?.tribeId,
        unit.hx,
        unit.hy,
        owner(unit.seat),
        group(unit.group),
        unit.level,
        stockOf(unit),
      ];
    }),
    vehicle: units('vehicle').map((unit) => [
      joins.vehicleType(unit.vehicle),
      joins.tribe(unit.tribe),
      unit.hx,
      unit.hy,
      unit.seat,
      group(unit.group),
      stockOf(unit),
    ]),
    person: units('person').map((unit) => [
      joins.job(unit.job),
      joins.tribe(unit.tribe),
      unit.hx,
      unit.hy,
      owner(unit.seat),
      group(unit.group),
      unit.behaviour,
      unit.gathers === undefined ? undefined : joins.good(unit.gathers),
      attached(unit, true),
      attached(unit, false),
      unit.crews === undefined ? undefined : `${at(unit.crews.vehicle)} ${unit.crews.inside}`,
      (unit.experience ?? [])
        .map(({ track, amount }) => `${typeof track === 'number' ? track : trackOf.get(track)}x${amount}`)
        .join('+'),
    ]),
    // The world build leaves a species without a living record to the presentation.
    animal: units('animal').flatMap((unit) => {
      const tribe = joins.species(unit.species);
      return tribe === undefined
        ? []
        : [[tribe, unit.hx, unit.hy, owner(unit.seat), group(unit.group), unit.behaviour]];
    }),
    signpost: units('signpost').map((unit) => [unit.hx, unit.hy, unit.seat]),
  };
  const built = {
    building: placed('building').map((row) => [
      row.typeId,
      row.tribe,
      row.x,
      row.y,
      row.owner,
      row.missionId,
      row.level,
      stocked((row.goods ?? []).map(({ good, amount }) => [good, amount])),
    ]),
    vehicle: placed('vehicle').map((row) => [
      row.typeId,
      row.tribe,
      row.x,
      row.y,
      row.owner,
      row.missionId,
      stocked((row.goods ?? []).map(({ good, amount }) => [good, amount])),
    ]),
    person: placed('human').map((row) => [
      row.jobType,
      row.tribe,
      row.x,
      row.y,
      row.owner,
      row.missionId,
      row.behaviourFlags,
      row.gatherGood,
      spot(row.home),
      spot(row.workplace),
      row.vehicle === undefined ? undefined : `${spot(row.vehicle)} ${row.vehicle.inside}`,
      (row.experience ?? []).map(({ track, amount }) => `${track}x${amount}`).join('+'),
    ]),
    animal: placed('animal').map((row) => [row.tribe, row.x, row.y, row.owner, row.missionId, row.flags]),
    signpost: placed('signpost').map((row) => [row.x, row.y, row.owner]),
  };
  const differences: string[] = [];
  for (const kind of Object.keys(lifted) as (keyof typeof lifted)[]) {
    const [ours, theirs] = [lifted[kind].map(String), built[kind].map(String)];
    const at = ours.findIndex((row, index) => row !== theirs[index]);
    if (at >= 0 || ours.length !== theirs.length)
      differences.push(
        `${map.id} ${kind} ${at}: ${ours[at]} / ${theirs[at]} (${ours.length} / ${theirs.length})`,
      );
  }
  const families = map.script.families.map((family) =>
    family.kind === 'marry'
      ? `marry ${at(family.woman)} ${at(family.man)}`
      : `childOf ${at(family.child)} ${at(family.woman)}`,
  );
  const links = familyLinks.map((link) =>
    link.kind === 'marry'
      ? `marry ${link.woman.hx},${link.woman.hy} ${link.man.hx},${link.man.hy}`
      : `childOf ${link.child.hx},${link.child.hy} ${link.woman.hx},${link.woman.hy}`,
  );
  if (String(families) !== String(links)) differences.push(`${map.id} families`);
  return differences;
}

describe.runIf(hasRealIr() && existsSync(mapsDir()))('v1 script documents of the content maps', () => {
  let maps: readonly LiftedMap[] = [];
  beforeAll(() => {
    const tables = conversionTables(conversionViewUnderTest());
    maps = mapIds().map((id): LiftedMap => {
      const { width, height } = JSON.parse(readFileSync(resolve(mapsDir(), `${id}.json`), 'utf8'));
      const cells = { width, height };
      const { document, report } = liftedScript(id, cells, tables);
      return { id, cells, meta: servedTextDocuments(id).meta, script: document, report };
    });
  }, CORPUS_TIMEOUT_MS);

  it('type every line but the raw lines of four reasons, on 17 maps', () => {
    const lines = maps.flatMap((map) => linesOf(map.script));
    const repeats = maps.flatMap((map) => rulesOf(map.script)).filter((rule) => rule.repeat === true).length;
    // A repeating rule's closing self-activation is the rule's `repeat`, no line.
    expect(lines.length + repeats).toBe(44_418);
    expect(lines.filter((line) => line.op === 'raw')).toHaveLength(98);
    expect(total(maps, 'rawLines')).toEqual({
      unknownOpcode: 34,
      playerNotASeat: 34,
      stanceUnreadable: 28,
      ruleOutOfScript: 2,
    });
    expect(maps.filter((map) => Object.keys(map.report.rawLines).length > 0)).toHaveLength(17);
  });

  it('keep verbatim or leave out only the rows of these reasons', () => {
    expect(total(maps, 'unparsed')).toEqual({
      // 124 `startposition` lines, 4 `setpalette` under `[misc_humannames]`, 8 stray lines, 2 lobby
      // continuation lines, a `tradeagreement` short of its numbers and the `HAI_Disable` that names
      // no seat.
      undecodedLine: 140,
      // `[allowedthings]` rows for the retired trades 36 to 39.
      nameWithoutRecord: 8,
      // A `diplomacy` row toward player 20.
      seatPastSeats: 1,
    });
    expect(total(maps, 'dropped')).toEqual({
      // Diplomacy rows, relation locks, first-sighting pairs and seat names written again.
      repeatedRow: 124,
      nameOfUnlistedSeat: 4,
      repeatedConditionSlot: 12,
      // What the world build skips too: the next test holds the units to its placements.
      unitNameUnresolved: 7,
      unitOffMap: 2,
      buildingOnTakenNode: 1,
      // 86 gatherers told to gather a good no record names.
      unitDetailUnresolved: 86,
    });
  });

  it('change the form of these rows and nothing else', () => {
    expect(total(maps, 'changed')).toEqual({
      repeat: 527,
      wholeMap: 403,
      tokenCount: 308,
      // 90 spawn lines and 553 placed people the content plays as another tribe and trade.
      legacyUnit: 643,
      surplusConditionSlots: 1,
    });
  });

  it('place the units the world build places, as the same content records', () => {
    const rows = rawIrUnderTest() as JoinRows;
    expect(maps.flatMap((map) => placementDifferences(map, rows))).toEqual([]);
  });

  it('store every settler as the tribe and trade the content plays it as, so joining again moves none', () => {
    const joins = contentJoins(rawIrUnderTest() as AuthoredJoinRows);
    const moved: string[] = [];
    const played = (where: string, tribe: string, job: string): void => {
      const pair = { tribe: joins.tribe(tribe) ?? -1, job: joins.job(job) ?? -1 };
      const again = joins.unit(pair.tribe, pair.job);
      if (again.tribe !== pair.tribe || again.job !== pair.job) moved.push(`${where}: ${tribe} ${job}`);
    };
    for (const { id, script } of maps) {
      for (const unit of script.units)
        if (unit.kind === 'person') played(`${id} ${unit.id}`, unit.tribe, unit.job);
      for (const line of linesOf(script)) {
        if ((line.op === 'SetHuman' || line.op === 'SetHumanX') && line.tribe !== null && line.job !== null)
          played(`${id} ${line.op}`, line.tribe, line.job);
      }
      for (const { seat, tasks } of script.computer) {
        for (const task of tasks)
          if (task.kind === 'createCreatures') played(`${id} seat ${seat}`, task.tribe, task.job);
      }
    }
    expect(moved).toEqual([]);
  });

  it('pace every repeating rule by a condition its place names, or by none', () => {
    const paces: Tally = {};
    for (const rule of maps.flatMap((map) => rulesOf(map.script))) {
      if (rule.repeat !== true) continue;
      const { pause, interval } = repeatTimes(rule);
      bump(paces, pause !== undefined ? 'pause' : interval !== undefined ? 'interval' : 'unpaced');
    }
    expect(paces).toEqual(REPEAT_PACES);
  });

  it('build the used-by index, every rule found among the uses of what it names', () => {
    const missing: string[] = [];
    for (const map of maps) {
      const index = scriptIndex(map);
      for (const [run, rule] of rulesOf(map.script).entries()) {
        if (index.rule(rule.id)?.run !== run) missing.push(`${map.id} ${rule.id}: run`);
        for (const referent of index.namedBy(rule.id)) {
          const used = index.usesOf(referent).some((use) => use.where !== 'computer' && use.rule === rule.id);
          if (!used) missing.push(`${map.id} ${rule.id}: ${JSON.stringify(referent)}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('read adjacent lines of a shortcut as one action row', () => {
    const pairs: Tally = {};
    for (const rule of maps.flatMap((map) => rulesOf(map.script))) {
      for (const row of actionRows(rule.actions)) {
        if (row.count === 2 && row.shortcut !== null) bump(pairs, row.shortcut);
      }
    }
    expect(pairs).toEqual(SHORTCUT_PAIRS);
  });

  it("read each map's ending as the lift set it", () => {
    const readings: Tally = {};
    for (const { meta, script } of maps) {
      const { choice, written } = readEnding(meta, script);
      bump(readings, `${meta.kind} ${choice} ${written}`);
    }
    expect(readings).toEqual(ENDING_READINGS);
  });
});

/** How the corpus's 527 repeating rules are paced (FORMAT.md "Interval and pause"). */
const REPEAT_PACES: Tally = { interval: 116, pause: 4, unpaced: 407 };
/** The corpus's action rows of two lines, by shortcut. */
const SHORTCUT_PAIRS: Tally = { bothWays: 225, unlockHouse: 6, unlockJob: 6 };
/** What `readEnding` reads for the corpus, by map kind, choice and what is written for it: every
 *  scenario ends by its own rules, and a skirmish by elimination unless its goal table hands the
 *  verdict to the script. */
const ENDING_READINGS: Tally = {
  'scenario ownRules current': 134,
  'skirmish eliminate current': 34,
  'skirmish ownRules current': 11,
};
