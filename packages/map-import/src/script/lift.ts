import { MapScript } from '@open-northland/data';
import type { MapStaticObjects } from '@open-northland/formats/ini';
import {
  CONTENT_NAME_ALIASES,
  currentScript,
  type Group,
  type GroupId,
  MAP_FORMAT_VERSION,
  type MapId,
  ScriptDocument,
  type TextId,
} from '@open-northland/map-format';
import { LEGACY_SPELLINGS } from '../legacy-spellings.js';
import { liftComputer } from './computer.js';
import { liftGroupRows } from './groups.js';
import { liftModules } from './modules.js';
import type { ScriptNames } from './names.js';
import { ScriptRegistry } from './registry.js';
import { LiftTally, type ScriptLiftReport, ScriptRefused, Unstorable } from './report.js';
import { liftRoster, liftSeats, tribeOfSeats } from './roster.js';
import { liftRules } from './rules.js';
import { type Lattice, liftUnits } from './units.js';

/** One original map's decoded script. */
export interface ScriptSource {
  readonly id: MapId;
  /** The folder's script with its modules; undefined for a folder without one. */
  readonly script: MapScript | undefined;
  /** The folder's authored units, when it carries them. */
  readonly entities?: MapStaticObjects | undefined;
  /** The size of the map's lattice in nodes, which every unit must lie on. */
  readonly lattice: Lattice;
  /** The groups the map's briefing pages look at or show by number. */
  readonly pageGroups?: readonly PageGroup[];
}

/** A group a briefing page names by its kind and the game's number. */
export interface PageGroup {
  readonly kind: Exclude<Group['kind'], 'animals'>;
  readonly number: number;
}

/** The key of a page's group among `LiftedScript.pageGroups`. */
export const pageGroupKey = ({ kind, number }: PageGroup): string => `${kind}:${number}`;

export interface LiftedScript {
  readonly document: ScriptDocument;
  /** Every text id the document names, for the texts document to hold a record of. */
  readonly texts: ReadonlySet<TextId>;
  readonly report: ScriptLiftReport;
  /** The group each page group of the source is, by `pageGroupKey`; one whose number a group of
   *  another kind holds is absent. */
  readonly pageGroups: ReadonlyMap<string, GroupId>;
}

/**
 * The v1 script document of an original map: its seats, lobby and relations, its units and their
 * groups, its rules in folders of typed lines, its computer seats and its modules. Names are the
 * content's slugs, joined as the world build joins them, so `names` decides what resolves. What the
 * typed form cannot hold is left out, as lost where the game reads it and as dropped where the game
 * skips it too, or, for a rule's line, is resolved as `ResolvedLine` says, each counted by reason in
 * `report`. Every name is written as the pack spells it now, a palette's and a module's slug too,
 * which no join reads. A map without a script lifts to an empty one. The groups `pageGroups` names
 * that no line or row does are listed after the others. Throws `ScriptRefused` (`script:` prefix) for
 * a script no document holds: something the game reads is past a list's cap.
 */
export function liftScript(
  { id, script: source, entities, lattice, pageGroups = [] }: ScriptSource,
  names: ScriptNames,
): LiftedScript {
  const script = source ?? MapScript.parse({});
  const registry = new ScriptRegistry();
  const tally = new LiftTally();
  const named = new Set<TextId>();
  const texts = (text: TextId): void => {
    named.add(text);
  };
  const seats = liftSeats({ names, tally }, script);
  const context = { names, registry, tally, texts, seatTribe: tribeOfSeats(seats) };

  const { units, families } = liftUnits({ ...context, lattice }, entities);
  liftGroupRows(context, script);
  const folders = liftRules({ ...context, rules: script.missions.length }, script.missions);
  const computer = liftComputer(context, script.ai);
  const roster = liftRoster(context, script, seats);
  const modules = liftModules(script.modules, names, texts);
  const pages = new Map<string, GroupId>();
  for (const group of pageGroups) {
    try {
      pages.set(pageGroupKey(group), registry.group(group.kind, group.number));
    } catch (error) {
      if (!(error instanceof Unstorable)) throw error;
    }
  }

  const parsed = ScriptDocument.safeParse({
    header: { document: 'script', format: MAP_FORMAT_VERSION, map: id },
    ...roster,
    ...registry.listed(),
    folders,
    computer,
    modules,
    units,
    families,
  });
  if (!parsed.success) {
    const [issue] = parsed.error.issues;
    throw new ScriptRefused(`${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`);
  }
  const { buildings = [], humans = [], animals = [], vehicles = [], guides = [] } = entities ?? {};
  const sourceUnits = buildings.length + humans.length + animals.length + vehicles.length + guides.length;
  return {
    document: currentScript(currentScript(parsed.data, LEGACY_SPELLINGS), CONTENT_NAME_ALIASES),
    texts: named,
    report: tally.report(sourceUnits),
    pageGroups: pages,
  };
}
