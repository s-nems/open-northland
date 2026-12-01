import { MapScript, type TerrainEntities } from '@open-northland/data';
import { MAP_FORMAT_VERSION, type MapId, ScriptDocument, type TextId } from '@open-northland/data/map-format';
import { computerSeatLines, liftComputer } from './computer.js';
import { liftGroupRows } from './groups.js';
import { keptLines } from './kept-lines.js';
import { liftModules } from './modules.js';
import type { ScriptNames } from './names.js';
import { ScriptRegistry } from './registry.js';
import { LiftTally, type ScriptLiftReport, ScriptRefused } from './report.js';
import { liftRoster } from './roster.js';
import { buildingSlotNumbers, liftRules } from './rules.js';
import { type Lattice, liftUnits } from './units.js';

/** One original map's decoded script. */
export interface ScriptSource {
  readonly id: MapId;
  /** The folder's script with its modules; undefined for a folder without one. */
  readonly script: MapScript | undefined;
  /** The folder's authored units, when it carries them. */
  readonly entities?: TerrainEntities | undefined;
  /** The size of the map's lattice in nodes, which every unit must lie on. */
  readonly lattice: Lattice;
}

export interface LiftedScript {
  readonly document: ScriptDocument;
  /** Every text id the document names, for the strings document to hold a record of. */
  readonly texts: ReadonlySet<TextId>;
  readonly report: ScriptLiftReport;
}

/**
 * The v1 script document of an original map: its seats, lobby and relations, its units and their
 * groups, its rules as one folder of typed lines, its computer seats and its modules. Names are the
 * content's slugs, joined as the world build joins them, so `names` decides what resolves. What the
 * typed form cannot hold stays as an `unparsed` row, is left out where the game skips it too, or, for
 * a rule's line, is resolved as `ResolvedLine` says, each counted by reason in `report`. A map without
 * a script lifts to an empty one. Throws `ScriptRefused` (`script:` prefix) for a script no document
 * holds: something the game reads is past a list's cap or outside its field's range and has no
 * `unparsed` place.
 */
export function liftScript(
  { id, script: source, entities, lattice }: ScriptSource,
  names: ScriptNames,
): LiftedScript {
  const script = source ?? MapScript.parse({});
  const registry = new ScriptRegistry();
  const tally = new LiftTally();
  const named = new Set<TextId>();
  const texts = (text: TextId): void => {
    named.add(text);
  };
  const context = { names, registry, tally, texts };

  const { units, families } = liftUnits({ ...context, lattice }, entities);
  const groupRows = liftGroupRows(context, script);
  const folders = liftRules(
    { ...context, rules: script.missions.length, buildingNumbers: buildingSlotNumbers(script.missions) },
    script.missions,
  );
  const seatLines = computerSeatLines(script.misc, script.ai);
  const computer = liftComputer(context, script.ai, seatLines);
  const roster = liftRoster(context, {
    ...script,
    misc: script.misc.filter((line) => !seatLines.has(line)),
  });
  const modules = liftModules(script.modules, texts);

  const { places, groups, signals, tributes } = registry.listed();
  const { seats, lobby, goals, relations, relationLocks, start } = roster;
  const kept = [...roster.kept, ...groupRows, ...computer.kept];
  const parsed = ScriptDocument.safeParse({
    header: { document: 'script', format: MAP_FORMAT_VERSION, map: id },
    seats,
    ...(lobby === undefined ? {} : { lobby }),
    ...(goals === undefined ? {} : { goals }),
    relations,
    relationLocks,
    places,
    groups,
    signals,
    tributes,
    units,
    families,
    start,
    folders,
    computer: computer.computer,
    modules,
    unparsed: keptLines(kept, roster.unread, tally, 'the kept rows of the script'),
  });
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw new ScriptRefused(`${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`);
  }
  const { buildings = [], humans = [], animals = [], vehicles = [], guides = [] } = entities ?? {};
  const sourceUnits = buildings.length + humans.length + animals.length + vehicles.length + guides.length;
  return { document: parsed.data, texts: named, report: tally.report(sourceUnits) };
}
