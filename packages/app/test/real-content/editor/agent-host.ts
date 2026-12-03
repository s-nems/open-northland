import { type CheckContent, headquartersKeys, housesInWater, mapChecks } from '@open-northland/editor/check';
import { createHistory, type History } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import type { AgentPorts } from '@open-northland/editor-agent/ports';
import { type AgentSession, createAgentSession } from '@open-northland/editor-agent/session';
import type { ToolReply } from '@open-northland/editor-agent/tools';
import { callTool } from '@open-northland/editor-agent/tools';
import { groundTable, type MapContentNames } from '@open-northland/map-format';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf } from '../../../src/content/map/content-names.js';
import { mapGroundRows } from '../../../src/content/map/ground.js';
import { agentMapPort, agentPortsOf } from '../../../src/editor/agent/ports.js';
import { createMapProblems } from '../../../src/editor/check/problems.js';
import { createGameStageCheck } from '../../../src/editor/check/worker/link.js';
import { loadMapDocuments } from '../../../src/editor/save/documents.js';
import { playerChoices } from '../../../src/editor/units/choices.js';
import { editorMessages } from '../../../src/i18n/editor/eng/index.js';
import { inThreadCheck } from '../../editor/support/map-check.js';
import { loadContentUnderTest, rawIrUnderTest, servedContentFile } from '../helpers.js';

/** A map of the content under test open for an agent, as the editor's page would serve it. */
export interface AgentHost {
  readonly model: MapModel;
  readonly history: History;
  readonly ports: AgentPorts;
  readonly session: AgentSession;
  /** Calls a tool as a server would. */
  call(name: string, args: unknown): Promise<ToolReply>;
  /** Stops the map's checks. */
  dispose(): void;
}

interface HostContent {
  readonly names: MapContentNames;
  readonly ground: ReturnType<typeof mapGroundRows>;
  readonly checks: CheckContent;
  readonly houseWater: ReturnType<typeof playerChoices>['houseWater'];
}

let hostContent: Promise<HostContent> | null = null;

/** What the checks and the agent read of the content under test, once per run. */
function contentUnderTest(): Promise<HostContent> {
  hostContent ??= (async () => {
    const ir = rawIrUnderTest() as ContentIr;
    const names = mapContentNamesOf(ir);
    if (names === null) throw new Error('the content has no names to check maps against');
    const { real } = await loadContentUnderTest();
    const choices = playerChoices(real, { content: (_kind, id) => id, stance: (stance) => stance });
    return {
      names,
      ground: mapGroundRows(ir),
      checks: {
        isHeadquarters: choices.isHeadquarters,
        links: choices.linkRules,
        houseTribe: choices.houseTribe,
        isMonster: choices.isMonster,
      },
      houseWater: choices.houseWater,
    };
  })();
  return hostContent;
}

/**
 * Map `mapId` of the content under test opened as the editor opens it, with its own history and the
 * page's problem checks, the check worker served in this thread, and the agent's ports over it in the
 * editor's English. No view is shown and the player is never busy.
 */
export async function openAgentHost(mapId: string): Promise<AgentHost> {
  const { names, ground, checks, houseWater } = await contentUnderTest();
  const served = await loadMapDocuments(mapId, names, servedContentFile, false);
  if (served.map === null) throw new Error(`map ${mapId} does not open`);
  const model = openMapModel(served.map, served.assets);
  const history = createHistory();
  const workerContent = {
    names,
    ground,
    headquarters: headquartersKeys(names, checks.isHeadquarters),
    houses: housesInWater(names, houseWater),
  };
  const problems = createMapProblems({
    model,
    history,
    checks: mapChecks(model, checks),
    game: createGameStageCheck(model, workerContent, inThreadCheck),
  });
  const mapPort = agentMapPort(model, history, problems);
  const ports = agentPortsOf({
    english: editorMessages,
    content: { names, checks, ground: groundTable(ground) },
    map: () => mapPort,
    host: { busy: () => null, view: () => null },
  });
  const session = createAgentSession();
  return {
    model,
    history,
    ports,
    session,
    call: (name, args) => callTool(ports, session, name, args),
    dispose: () => problems.dispose(),
  };
}
