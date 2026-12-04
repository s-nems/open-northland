import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { type ContentSet, LANGUAGES, type Language, type SubMapId } from '@open-northland/data';
import { type CheckContent, headquartersKeys, housesInWater, mapChecks } from '@open-northland/editor/check';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel, scopeOf } from '@open-northland/editor/model';
import { drawnScript } from '@open-northland/editor/rules';
import type { AgentPorts, ContentPort, PlacementPort } from '@open-northland/editor-agent/ports';
import { type AgentSession, createAgentSession } from '@open-northland/editor-agent/session';
import type { ToolReply } from '@open-northland/editor-agent/tools';
import { callTool } from '@open-northland/editor-agent/tools';
import { groundTable, type LoweredScript, type MapContentNames } from '@open-northland/map-format';
import { systems } from '@open-northland/sim';
import type { GuiStrings } from '../../../src/content/gui/gfx.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf } from '../../../src/content/map/content-names.js';
import { mapGroundRows } from '../../../src/content/map/ground.js';
import { lowerMapScript, MapScriptUnreadable } from '../../../src/content/map/loader.js';
import { englishNames } from '../../../src/editor/agent/english-names.js';
import { placementGround, type WorldPlacementGround } from '../../../src/editor/agent/placement.js';
import { agentMapPort, agentPortsOf } from '../../../src/editor/agent/ports.js';
import { buildingProduction } from '../../../src/editor/agent/production.js';
import { createMapProblems } from '../../../src/editor/check/problems.js';
import { createGameStageCheck } from '../../../src/editor/check/worker/link.js';
import { loadMapDocuments } from '../../../src/editor/save/documents.js';
import { type PlayerChoices, playerChoices } from '../../../src/editor/units/choices.js';
import type { EditorWorld } from '../../../src/editor/view/world/build.js';
import { createEditorWorldBuilder, type EditorWorldRequest } from '../../../src/editor/view/world/rebuild.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';
import { inThreadCheck } from '../../editor/support/map-check.js';
import { contentDir, loadContentUnderTest, rawIrUnderTest, servedContentFile } from '../helpers.js';

/** Where the served content keeps the game's string tables, one file per language. */
const stringsFile = (language: Language): string => `gui/strings/${language}.json`;
const ENGLISH: Language = 'eng';

/** A map of the content under test open for an agent, as the editor's page would serve it. */
export interface AgentHost {
  readonly model: MapModel;
  readonly history: History;
  readonly ports: AgentPorts;
  readonly session: AgentSession;
  /** Calls a tool as a server would. */
  call(name: string, args: unknown): Promise<ToolReply>;
  /** The editor world of a scope and the ground the agent places on, built as the placement port
   *  builds it, from the same cache. */
  placed(scope: SubMapId | null): PlacedScope;
  /** Stops the map's checks. */
  dispose(): void;
}

interface HostContent {
  readonly ir: ContentIr;
  readonly content: ContentSet;
  readonly names: MapContentNames;
  readonly ground: ReturnType<typeof mapGroundRows>;
  readonly checks: CheckContent;
  readonly choices: PlayerChoices;
  /** The game's English string tables, null for content without them. */
  readonly english: GuiStrings | null;
}

/** An editor world of one scope and the agent's ground on it. */
export interface PlacedScope {
  readonly world: EditorWorld;
  readonly ground: WorldPlacementGround;
}

let hostContent: Promise<HostContent> | null = null;

/** The served string tables of `language` in the content under test, as the page fetches them. */
function servedStrings(language: Language): GuiStrings | null {
  const file = resolve(contentDir(), stringsFile(language));
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as GuiStrings) : null;
}

/** The names the game shows for a content name in each language besides English, read as the English
 *  ones are, which the agent's search finds content by. */
function otherNamesOf(content: ContentSet): NonNullable<ContentPort['otherNames']> {
  const lookups = LANGUAGES.filter((language) => language !== ENGLISH).flatMap((language) => {
    const strings = servedStrings(language);
    return strings === null ? [] : [englishNames(content, strings)];
  });
  return (kind, slug) => [...new Set(lookups.flatMap((lookup) => lookup(kind, slug) ?? []))];
}

/** What the checks and the agent read of the content under test, once per run. */
function contentUnderTest(): Promise<HostContent> {
  hostContent ??= (async () => {
    const ir = rawIrUnderTest() as ContentIr;
    const names = mapContentNamesOf(ir);
    if (names === null) throw new Error('the content has no names to check maps against');
    const { real, merge } = await loadContentUnderTest();
    const choices = playerChoices(real, { content: (_kind, id) => id, stance: (stance) => stance });
    return {
      ir,
      content: merge.content,
      names,
      ground: mapGroundRows(ir),
      checks: {
        isHeadquarters: choices.isHeadquarters,
        links: choices.linkRules,
        houseTribe: choices.houseTribe,
        isMonster: choices.isMonster,
      },
      choices,
      english: servedStrings(ENGLISH),
    };
  })();
  return hostContent;
}

/** The script of a scope as the world build reads it, null for one the content cannot lower, which the
 *  editor draws without its script. */
function loweredScript(model: MapModel, scope: SubMapId | null, ir: ContentIr): LoweredScript | null {
  const { script, texts } = scopeOf(model, scope);
  try {
    return lowerMapScript(drawnScript(script), ir, { texts, meta: model.meta });
  } catch (err) {
    if (!(err instanceof MapScriptUnreadable)) throw err;
    return null;
  }
}

/**
 * The agent's placement over `model`: each scope's editor world built as the editor's view builds it,
 * once per units, seats and terrain it reads, its terrain kept while only the units change. A stroke
 * edits the terrain in place, so the terrain counts as the same while the model records no edit of it.
 */
function hostPlacement(
  model: MapModel,
  host: HostContent,
): {
  readonly port: PlacementPort;
  placed(scope: SubMapId | null): PlacedScope;
} {
  interface Built extends PlacedScope {
    readonly reads: readonly unknown[];
    readonly generation: number;
    readonly build: (request: EditorWorldRequest) => EditorWorld;
  }
  const { ir, content, choices } = host;
  const built = new Map<SubMapId | null, Built>();
  const terrainKept = (scope: SubMapId | null, before: Built) =>
    before.reads[0] === scopeOf(model, scope).terrain &&
    (model.generation === before.generation ||
      !model
        .edited(before.generation)
        .some((edited) => edited.subMap === scope && edited.document === 'terrain'));
  const placed = (scope: SubMapId | null): PlacedScope => {
    const { terrain, script } = scopeOf(model, scope);
    const reads = [terrain, script.units, script.seats];
    const before = built.get(scope);
    const sameTerrain = before !== undefined && terrainKept(scope, before);
    if (sameTerrain && reads.every((read, at) => read === before.reads[at])) return before;
    const build = sameTerrain ? before.build : createEditorWorldBuilder({ ir, content });
    const lowered = loweredScript(model, scope, ir);
    const world = build({
      terrain: sameTerrain ? null : { kind: 'whole', terrain },
      script: lowered?.script ?? null,
      entities: lowered?.entities ?? null,
    });
    const next = {
      reads,
      generation: model.generation,
      build,
      world,
      ground: placementGround(world, choices.footprint),
    };
    built.set(scope, next);
    return next;
  };
  const ships = new Set(content.vehicles.filter((row) => systems.isShipVehicle(row)).map((row) => row.id));
  return {
    placed,
    port: {
      ground: async (scope) => placed(scope).ground,
      unavailable: 'The host could not build the ground of this scope.',
      houseOf: (houseType, tribe) => choices.houseOfType(houseType, tribe),
      sails: (vehicle) => ships.has(vehicle),
    },
  };
}

/** The building type of a seat's headquarters, as the agent names it. */
export const HEADQUARTERS_TYPE = systems.HEADQUARTERS_BUILDING_ID;

/**
 * Map `mapId` of the content under test opened as the editor opens it, with its own history and the
 * page's problem checks, the check worker served in this thread, and the agent's ports over it in the
 * editor's English. No view is shown and the player is never busy.
 */
export async function openAgentHost(mapId: string): Promise<AgentHost> {
  const content = await contentUnderTest();
  const { names, ground, checks, choices, english } = content;
  const served = await loadMapDocuments(mapId, names, servedContentFile, false);
  if (served.map === null) throw new Error(`map ${mapId} does not open`);
  const model = openMapModel(served.map, served.assets);
  const history = createHistory();
  const workerContent = {
    names,
    ground,
    headquarters: headquartersKeys(names, checks.isHeadquarters),
    houses: housesInWater(names, choices.houseWater),
  };
  const problems = createMapProblems({
    model,
    history,
    checks: mapChecks(model, checks),
    game: createGameStageCheck(model, workerContent, inThreadCheck),
  });
  const mapPort = agentMapPort(model, history, problems);
  const placement = hostPlacement(model, content);
  const appPorts = agentPortsOf({
    english: editorMessages,
    content: {
      names,
      checks,
      ground: groundTable(ground),
      trade: { holds: choices.equipment.holds, takesBody: choices.body.takes },
      ...(english === null ? {} : { displayName: englishNames(content.content, english) }),
      production: buildingProduction(content.content),
    },
    map: () => mapPort,
    host: { busy: () => null, view: () => null },
    placement: placement.port,
  });
  // The app's ports take no names in other languages yet; the content port gives them for search.
  const withNames = {
    ...appPorts,
    content: { ...appPorts.content, otherNames: otherNamesOf(content.content) },
  };
  const session = createAgentSession();
  return {
    model,
    history,
    ports: withNames,
    session,
    call: (name, args) => callTool(withNames, session, name, args),
    placed: placement.placed,
    dispose: () => problems.dispose(),
  };
}
