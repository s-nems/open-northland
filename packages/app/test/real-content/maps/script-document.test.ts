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
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveAuthoredPlacements } from '../../../src/game/world/authored-placements.js';
import { hasRealIr, mapIds, mapsDir, rawIrUnderTest } from '../helpers.js';
import { realLoweredScript } from '../real-map-world.js';
import { servedScript, servedTextDocuments } from './served-documents.js';

/**
 * Every v1 script document the content serves, over the same run's IR. The counts are those of the
 * shipped corpus: 179 maps, 7,234 rules, 44,418 lines. The terrain corpus test holds what needs a
 * map's decoded terrain: the format's stages and the save in the editor.
 */

/** Reading and lowering every map; a hang guard sized for a contended machine. */
const CORPUS_TIMEOUT_MS = 600_000;

interface ServedMap {
  readonly id: string;
  readonly cells: { readonly width: number; readonly height: number };
  readonly meta: MetaDocument;
  readonly script: ScriptDocument;
}

type Tally = Record<string, number>;

function bump(tally: Tally, key: string, count = 1): void {
  tally[key] = (tally[key] ?? 0) + count;
}

const rulesOf = (script: ScriptDocument) => script.folders.flatMap((folder) => folder.rules);
const linesOf = (script: ScriptDocument) =>
  rulesOf(script).flatMap((rule) => [...rule.conditions, ...rule.actions]);

type UnitOf<Kind extends Unit['kind']> = Extract<Unit, { kind: Kind }>;

/** The rows the comparison joins a stored name back through. */
type JoinRows = AuthoredJoinRows & {
  readonly jobExperience: readonly { readonly typeId: number; readonly id: string }[];
};

/**
 * Where a map's units differ from the placements the world build makes of its lowered script: per kind, the first unit that is another record, node, owner or group number, or has
 * another stock, home, workplace, vehicle seat or experience; and the family links by their nodes.
 */
function placementDifferences(map: ServedMap, rows: JoinRows): string[] {
  const entities = realLoweredScript(map.id)?.entities;
  if (entities === undefined) return [`${map.id}: the script does not lower`];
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
  /** Goods by type id with their amounts summed, as a unit stores one entry per good. */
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

  const stored = {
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
  for (const kind of Object.keys(stored) as (keyof typeof stored)[]) {
    const [ours, theirs] = [stored[kind].map(String), built[kind].map(String)];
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
  let maps: readonly ServedMap[] = [];
  beforeAll(() => {
    maps = mapIds().map((id): ServedMap => {
      const { width, height } = JSON.parse(readFileSync(resolve(mapsDir(), `${id}.json`), 'utf8'));
      return {
        id,
        cells: { width, height },
        meta: servedTextDocuments(id).meta,
        script: servedScript(id).document,
      };
    });
  }, CORPUS_TIMEOUT_MS);

  it('type every line but 98 raw lines, on 17 maps', () => {
    const lines = maps.flatMap((map) => linesOf(map.script));
    const repeats = maps.flatMap((map) => rulesOf(map.script)).filter((rule) => rule.repeat === true).length;
    // A repeating rule's closing self-activation is the rule's `repeat`, no line.
    expect(lines.length + repeats).toBe(44_418);
    expect(lines.filter((line) => line.op === 'raw')).toHaveLength(98);
    expect(maps.filter((map) => linesOf(map.script).some((line) => line.op === 'raw'))).toHaveLength(17);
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

  it("read each map's ending as its documents set it", () => {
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
