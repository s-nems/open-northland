import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { GuiStrings } from '@open-northland/content/gui/gfx';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapContentNamesOf } from '@open-northland/content/map/content-names';
import { mapGroundRows } from '@open-northland/content/map/ground';
import { type ContentSet, LANGUAGES, type Language, type SubMapId } from '@open-northland/data';
import { type CheckContent, headquartersKeys, housesInWater, mapChecks } from '@open-northland/editor/check';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import type { AgentPorts, PlacementPort } from '@open-northland/editor-agent/ports';
import { type AgentSession, createAgentSession } from '@open-northland/editor-agent/session';
import type { ToolReply } from '@open-northland/editor-agent/tools';
import { callTool } from '@open-northland/editor-agent/tools';
import { groundTable, type MapContentNames } from '@open-northland/map-format';
import { systems } from '@open-northland/sim';
import { englishNames, otherNames } from '../../../../editor-ui/src/agent/english-names.js';
import { objectKinds } from '../../../../editor-ui/src/agent/object-kinds.js';
import {
  objectNames,
  placementGround,
  type WorldPlacementGround,
} from '../../../../editor-ui/src/agent/placement.js';
import { agentMapPort, agentPortsOf } from '../../../../editor-ui/src/agent/ports.js';
import { buildingProduction } from '../../../../editor-ui/src/agent/production.js';
import { createMapProblems } from '../../../../editor-ui/src/check/problems.js';
import { createGameStageCheck } from '../../../../editor-ui/src/check/worker/link.js';
import { editorMessages } from '../../../../editor-ui/src/i18n/eng/index.js';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';
import { type PlayerChoices, playerChoices } from '../../../../editor-ui/src/units/choices.js';
import type { EditorWorld } from '../../../../editor-ui/src/view/world/build.js';
import {
  builtFromCurrent,
  type WorldDocuments,
  worldDocumentsOf,
} from '../../../../editor-ui/src/view/world/documents.js';
import {
  createEditorWorldBuilder,
  type EditorWorldRequest,
} from '../../../../editor-ui/src/view/world/rebuild.js';
import { loweredScript } from '../../../../editor-ui/src/view/world/start.js';
import {
  createTerrainOutbox,
  type TerrainOutbox,
} from '../../../../editor-ui/src/view/world/terrain-post.js';
import { inThreadCheck } from '../../../../editor-ui/test/support/map-check.js';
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
  /** Stops the map's checks and what follows its terrain. */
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
  /** The string tables of the other languages the content holds. */
  readonly others: readonly GuiStrings[];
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
        houseNation: choices.houseNation,
        isMonster: choices.isMonster,
      },
      choices,
      english: servedStrings(ENGLISH),
      others: LANGUAGES.filter((language) => language !== ENGLISH).flatMap((language) => {
        const strings = servedStrings(language);
        return strings === null ? [] : [strings];
      }),
    };
  })();
  return hostContent;
}

/**
 * The agent's placement over `model`: each scope's editor world built as the editor's view builds it,
 * in this thread: the terrain crosses whole first and then as what changed since, the script as the
 * world build reads it, and a world is built again once it is not of the documents as they stand.
 */
function hostPlacement(
  model: MapModel,
  host: HostContent,
): {
  readonly port: PlacementPort;
  placed(scope: SubMapId | null): PlacedScope;
  dispose(): void;
} {
  interface Built extends PlacedScope {
    readonly documents: WorldDocuments;
    readonly terrain: TerrainOutbox;
    readonly build: (request: EditorWorldRequest) => EditorWorld;
  }
  const { ir, content, choices } = host;
  const names = objectNames(content);
  const built = new Map<SubMapId | null, Built>();
  const placed = (scope: SubMapId | null): PlacedScope => {
    const before = built.get(scope);
    if (before !== undefined && builtFromCurrent(model, scope, before.documents)) return before;
    const terrain = before?.terrain ?? createTerrainOutbox(model, scope);
    const build = before?.build ?? createEditorWorldBuilder({ ir, content });
    const lowered = loweredScript(model, scope, ir);
    const documents = worldDocumentsOf(model, scope);
    const world = build({
      terrain: terrain.take(),
      script: lowered?.script ?? null,
      entities: lowered?.entities ?? null,
    });
    const next = {
      documents,
      terrain,
      build,
      world,
      ground: placementGround(world, choices.footprint, names),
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
    dispose() {
      for (const { terrain } of built.values()) terrain.dispose();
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
  const { names, ground, checks, choices, english, others } = content;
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
  const ports = agentPortsOf({
    english: editorMessages,
    content: {
      names,
      people: choices.played,
      checks,
      ground: groundTable(ground),
      trade: { holds: choices.equipment.holds, takesBody: choices.body.takes, people: choices.played },
      ...(english === null ? {} : { displayName: englishNames(content.content, english) }),
      ...(others.length === 0 ? {} : { otherNames: otherNames(content.content, others) }),
      production: buildingProduction(content.content),
      objectKind: objectKinds(content.content),
    },
    map: () => mapPort,
    host: { busy: () => null, view: () => null },
    placement: placement.port,
  });
  const session = createAgentSession();
  return {
    model,
    history,
    ports,
    session,
    call: (name, args) => callTool(ports, session, name, args),
    placed: placement.placed,
    dispose() {
      problems.dispose();
      placement.dispose();
    },
  };
}
