import { safeInt } from '@open-northland/data';
import { BARE_QUOTE, type RuleSection } from './grammar.js';

/** The decoded `StaticObjects` placements of one map - the on-disk `entities` layer's shape. */
export interface MapStaticObjects {
  /**
   * `sethouse` placements: `[GfxHouse]` EditName + level pick the building type. `player` is the
   * verb's first column, 0-based like `sethuman`'s (observation: its per-value position centroids
   * coincide with the matching `sethuman` clusters). The fourth column is a constant flag, not an
   * owner: `1` on 96 of 98 house-placing maps and `0` on the rest.
   */
  buildings: {
    name: string;
    level: number;
    player: number;
    hx: number;
    hy: number;
    /** The mission object id `[MissionData]` addresses this placement by. */
    missionId?: number;
    /** Authored starting stock from the `addgoods` verbs following this `sethouse`, names verbatim. */
    goods?: { name: string; count: number }[];
  }[];
  humans: {
    tribe: string;
    role: string;
    player: number;
    hx: number;
    hy: number;
    missionId?: number;
    /** The 32-bit behaviour mask the `*BehaviourFlag` results share. */
    behaviourFlags?: number;
    /** The human's authored produced good (`setproducedgood`): a good name verbatim. */
    producedGood?: string;
    /** The buildings this human is authored into (`attachtohouse`), in source order, each with the role
     *  column: 1 home, 2 work, 4 a builder's construction site, any other nothing. */
    attach?: { hx: number; hy: number; role: number }[];
    /** The vehicle this human crews (`attachtovehicle`), by its `setvehicle` half-cell; `inside` once a
     *  `moveintovehicle` boards him. */
    boardVehicleAt?: { hx: number; hy: number; inside: boolean };
    /** Starting experience (`setexpierence`, the corpus spelling) per `humanjobexperiencetype` track, in
     *  source order; a repeated track adds up. */
    experience?: { track: number; amount: number }[];
  }[];
  animals: {
    species: string;
    player: number;
    hx: number;
    hy: number;
    missionId?: number;
    behaviour?: number;
  }[];
  vehicles: {
    tribe: string;
    type: string;
    player: number;
    hx: number;
    hy: number;
    missionId?: number;
    goods?: { name: string; count: number }[];
  }[];
  guides: { player: number; hx: number; hy: number }[];
  /** The `marry` and `childOfWoman` lines in source order, positions verbatim. */
  familyLinks: (
    | { kind: 'marry'; woman: HalfCell; man: HalfCell }
    | { kind: 'childOfWoman'; child: HalfCell; woman: HalfCell }
  )[];
}

interface HalfCell {
  hx: number;
  hy: number;
}

/** The verbs that place an entity, each ending the previous placement's block of modifiers. */
const PLACEMENT_VERBS = new Set(['sethouse', 'sethuman', 'setanimal', 'setvehicle', 'setguide']);

/** Every verb the original's `[StaticObjects]` loader reads, lower-cased; it skips any other line. */
const STATIC_OBJECT_VERBS: ReadonlySet<string> = new Set([
  ...PLACEMENT_VERBS,
  'addgoods',
  'setproducedgood',
  'attachtohouse',
  'attachtovehicle',
  'moveintovehicle',
  'setexpierence',
  'marry',
  'childofwoman',
]);

/** Verbs the original's loader recognises but never acts on, so a line naming one changes nothing. */
const SKIPPED_STATIC_OBJECT_VERBS: ReadonlySet<string> = new Set(['allowjob', 'forbidjob']);

/** What the id and behaviour columns hold when they carry nothing: the corpus writes them as 0. */
const EMPTY_COLUMN = 0;

/**
 * Extracts a map's `[StaticObjects]` authored placements. Verb grammar, with every coordinate a
 * half-cell on the `emla` 2W x 2H lattice:
 *
 * ```
 * sethouse   <player(0-based)> "<GfxHouse EditName>" <level> <1: constant, unknown> <hx> <hy> <missionId>
 * sethuman   <player(0-based)> "<tribe>" "<jobtype role>" <hx> <hy> <missionId> <behaviourFlags>
 * setanimal  <player(20: wild)> "<tribe: the species>" "<animal type>" <hx> <hy> <missionId> <behaviour>
 * setvehicle <player(0-based)> "<tribe>" "<vehicletype>" <hx> <hy> <missionId> [<0: never read>]
 * setguide   <player(0-based)> <hx> <hy>
 * addgoods   "<goodtype name>" <count>
 * setproducedgood "<goodtype name>"
 * attachtohouse <hx> <hy> <role>
 * attachtovehicle <hx> <hy>
 * moveintovehicle
 * setexpierence <humanjobexperiencetype> <amount>
 * marry <woman hx> <woman hy> <man hx> <man hy>
 * childOfWoman <child hx> <child hy> <woman hx> <woman hy>
 * ```
 *
 * `addgoods` stocks the entity placed by the immediately preceding `sethouse` or `setvehicle`. Its
 * good is usually a quoted name; the rare unquoted numeric variant (`addgoods 49 1000`) is a goodtype
 * typeId kept verbatim as its digit string.
 *
 * `setproducedgood` belongs to the enclosing `sethuman`: the original scopes that pick to the settler
 * rather than its hut, and its own UI offers the change on the selected settler. It is
 * not only a gatherer's resource, since workshop trades author their product the same way
 * (`baker` -> `bread`). Names stay verbatim, the join key the loader resolves against the IR.
 *
 * `attachtohouse` scopes to its enclosing `sethuman` the same way, and repeats: a human may name both a
 * home and a workplace. Its coordinates are the target `sethouse`'s own anchor half-cell, never an
 * interior one.
 *
 * `attachtovehicle` names the `setvehicle` half-cell the enclosing `sethuman` crews, and a later
 * `moveintovehicle` in the same block boards him; one without an attach has no vehicle and is dropped.
 * Fifteen corpus `setvehicle` rows carry an eighth `0` column the original never reads.
 *
 * `setexpierence` adds starting experience to the enclosing `sethuman`, in the unit of the tribe's
 * `needfor*` amounts (original behavior: both read one per-track counter).
 *
 * `marry` and `childOfWoman` name two humans by their placement half-cells and belong to no block.
 * Original behavior: each runs where it stands in the file, over the humans placed so far, so a map
 * repeats a `marry` after the second spouse's `sethuman`; the first position must hold the woman (a
 * child for `childOfWoman`). The one corpus line naming a single position names a man there and marries
 * no one, so a line short of four positions is dropped.
 *
 * `onUnknownVerb` receives each line whose verb the original's loader does not recognise.
 */
export function extractStaticObjects(
  sections: readonly RuleSection[],
  onUnknownVerb?: (verb: string) => void,
): MapStaticObjects | undefined {
  const sec = sections.find((s) => s.name === 'StaticObjects');
  if (sec === undefined) return undefined;
  const int = (v: string | undefined): number | undefined => {
    const n = safeInt(v);
    return n === undefined || n < 0 ? undefined : n;
  };
  const optionalColumn = (v: string | undefined): number | undefined => {
    const n = int(v);
    return n === EMPTY_COLUMN ? undefined : n;
  };
  const halfCellPair = (values: readonly string[]): [HalfCell, HalfCell] | undefined => {
    const [ax, ay, bx, by] = values.map(int);
    if (ax === undefined || ay === undefined || bx === undefined || by === undefined) return undefined;
    return [
      { hx: ax, hy: ay },
      { hx: bx, hy: by },
    ];
  };
  const out: MapStaticObjects = {
    buildings: [],
    humans: [],
    animals: [],
    vehicles: [],
    guides: [],
    familyLinks: [],
  };
  // The entity the next `addgoods` run stocks: the last captured `sethouse` or `setvehicle`, which any
  // other line retargets away from.
  let goodsTarget: MapStaticObjects['buildings'][number] | MapStaticObjects['vehicles'][number] | undefined;
  // The human the next in-block modifier applies to: the last captured `sethuman`. It survives the
  // uncaptured in-block modifiers, so only a placement verb retargets it.
  let humanTarget: MapStaticObjects['humans'][number] | undefined;
  for (const p of sec.props) {
    // Original behavior: the verbs match case-insensitively, and five corpus lines write `SETEXPIERENCE`.
    const key = p.key.toLowerCase();
    if (!STATIC_OBJECT_VERBS.has(key) && !SKIPPED_STATIC_OBJECT_VERBS.has(key)) onUnknownVerb?.(p.key);
    if (key !== 'addgoods') goodsTarget = undefined;
    if (PLACEMENT_VERBS.has(key)) humanTarget = undefined;
    if (key === 'marry') {
      const pair = halfCellPair(p.values);
      if (pair !== undefined) out.familyLinks.push({ kind: 'marry', woman: pair[0], man: pair[1] });
    } else if (key === 'childofwoman') {
      const pair = halfCellPair(p.values);
      if (pair !== undefined) out.familyLinks.push({ kind: 'childOfWoman', child: pair[0], woman: pair[1] });
    } else if (key === 'setexpierence') {
      const [trackRaw, amountRaw] = p.values;
      const track = int(trackRaw);
      const amount = int(amountRaw);
      if (humanTarget === undefined || track === undefined || amount === undefined || amount <= 0) continue;
      humanTarget.experience ??= [];
      humanTarget.experience.push({ track, amount });
    } else if (key === 'setproducedgood') {
      const [name] = p.values;
      if (humanTarget !== undefined && name !== undefined) humanTarget.producedGood = name;
    } else if (key === 'attachtohouse') {
      const [hxRaw, hyRaw, roleRaw] = p.values;
      const hx = int(hxRaw);
      const hy = int(hyRaw);
      const role = int(roleRaw);
      if (humanTarget === undefined || hx === undefined || hy === undefined || role === undefined) continue;
      humanTarget.attach ??= [];
      humanTarget.attach.push({ hx, hy, role });
    } else if (key === 'attachtovehicle') {
      const [hxRaw, hyRaw] = p.values;
      const hx = int(hxRaw);
      const hy = int(hyRaw);
      if (humanTarget === undefined || hx === undefined || hy === undefined) continue;
      humanTarget.boardVehicleAt = { hx, hy, inside: false };
    } else if (key === 'moveintovehicle') {
      if (humanTarget?.boardVehicleAt !== undefined) humanTarget.boardVehicleAt.inside = true;
    } else if (key === 'addgoods') {
      const [name, countRaw] = p.values;
      const count = int(countRaw);
      if (goodsTarget === undefined || name === undefined || count === undefined || count === 0) continue;
      goodsTarget.goods ??= [];
      goodsTarget.goods.push({ name, count });
    } else if (key === 'sethouse') {
      const [playerRaw, name, levelRaw, , hxRaw, hyRaw, missionIdRaw] = p.values;
      const level = int(levelRaw);
      const player = int(playerRaw);
      const hx = int(hxRaw);
      const hy = int(hyRaw);
      const missionId = optionalColumn(missionIdRaw);
      if (
        name === undefined ||
        level === undefined ||
        player === undefined ||
        hx === undefined ||
        hy === undefined
      )
        continue;
      const building = { name, level, player, hx, hy, ...(missionId !== undefined ? { missionId } : {}) };
      out.buildings.push(building);
      goodsTarget = building;
    } else if (key === 'sethuman') {
      // Original behavior: the numbers are read with the integer reader, which steps over anything
      // before the next digit or sign, a doubled closing quote's bare `"` included. A doubled opening
      // quote (`""soldier_bow_long"`, once in the corpus) reads as an empty job name instead, which matches
      // no `[jobtype]`: the original places a human of the undefined job 0 there, not the archer, and
      // the line is dropped here.
      const [playerRaw, tribe, role, hxRaw, hyRaw, missionIdRaw, behaviourRaw] = p.values.filter(
        (value) => value !== BARE_QUOTE,
      );
      const player = int(playerRaw);
      const hx = int(hxRaw);
      const hy = int(hyRaw);
      const missionId = optionalColumn(missionIdRaw);
      const behaviourFlags = optionalColumn(behaviourRaw);
      if (
        tribe === undefined ||
        role === undefined ||
        player === undefined ||
        hx === undefined ||
        hy === undefined
      )
        continue;
      const human = {
        tribe,
        role,
        player,
        hx,
        hy,
        ...(missionId !== undefined ? { missionId } : {}),
        ...(behaviourFlags !== undefined ? { behaviourFlags } : {}),
      };
      out.humans.push(human);
      humanTarget = human;
    } else if (key === 'setanimal') {
      const [playerRaw, species, , hxRaw, hyRaw, missionIdRaw, behaviourRaw] = p.values;
      const player = int(playerRaw);
      const hx = int(hxRaw);
      const hy = int(hyRaw);
      const missionId = optionalColumn(missionIdRaw);
      const behaviour = optionalColumn(behaviourRaw);
      if (species === undefined || player === undefined || hx === undefined || hy === undefined) continue;
      out.animals.push({
        species,
        player,
        hx,
        hy,
        ...(missionId !== undefined ? { missionId } : {}),
        ...(behaviour !== undefined ? { behaviour } : {}),
      });
    } else if (key === 'setvehicle') {
      const [playerRaw, tribe, type, hxRaw, hyRaw, missionIdRaw] = p.values;
      const player = int(playerRaw);
      const hx = int(hxRaw);
      const hy = int(hyRaw);
      const missionId = optionalColumn(missionIdRaw);
      if (
        tribe === undefined ||
        type === undefined ||
        player === undefined ||
        hx === undefined ||
        hy === undefined
      )
        continue;
      const vehicle = { tribe, type, player, hx, hy, ...(missionId !== undefined ? { missionId } : {}) };
      out.vehicles.push(vehicle);
      goodsTarget = vehicle;
    } else if (key === 'setguide') {
      const [playerRaw, hxRaw, hyRaw] = p.values;
      const player = int(playerRaw);
      const hx = int(hxRaw);
      const hy = int(hyRaw);
      if (player === undefined || hx === undefined || hy === undefined) continue;
      out.guides.push({ player, hx, hy });
    }
  }
  const placed =
    out.buildings.length + out.humans.length + out.animals.length + out.vehicles.length + out.guides.length;
  return placed === 0 ? undefined : out;
}
