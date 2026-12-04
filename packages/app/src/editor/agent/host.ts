import type { ContentSet } from '@open-northland/data';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import type { AgentPorts } from '@open-northland/editor-agent/ports';
import { createAgentSession } from '@open-northland/editor-agent/session';
import { AGENT_TOOLS, callTool } from '@open-northland/editor-agent/tools';
import { groundTable, type MapContentNames } from '@open-northland/map-format';
import { loadGuiStrings } from '../../content/gui/gfx.js';
import { loadEditorMessages } from '../../i18n/editor/index.js';
import type { EditorAgentHost, EditorAgentReply } from '../../view/platform/editor-agent.js';
import type { MapProblems } from '../check/problems.js';
import type { PlayerChoices } from '../units/choices.js';
import { englishNames } from './english-names.js';
import { type AgentPortsSource, agentMapPort, agentPortsOf } from './ports.js';
import { buildingProduction } from './production.js';

/** How long a write waits for what the player holds open before the tools answer that the player is
 *  busy. An agent design value: long enough for a click to end, short of a client giving up. */
export const BUSY_WAIT_MS = 2500;
/** How often a waiting write looks again. */
export const BUSY_POLL_MS = 100;

/** Something the player holds open that an agent's edit must wait for: in English what it is, else null. */
export type BusySource = () => string | null;

/** What one open map gives the agent's host. */
export interface EditorAgentSource {
  readonly model: MapModel;
  readonly history: History;
  readonly problems: Pick<MapProblems, 'settled'>;
  /** Asked in order; the first busy one names what an edit waits for. */
  readonly busy: readonly BusySource[];
  /** What the ports read that loads at the first call: the editor's English catalogue and the content. */
  readonly load: () => Promise<Pick<AgentPortsSource, 'english' | 'content'>>;
}

/** An attached map's host, which answers no more once closed. */
export interface OpenEditorAgentHost extends EditorAgentHost {
  close(): void;
}

const WRITE_TOOLS: ReadonlySet<string> = new Set(
  AGENT_TOOLS.filter((tool) => !tool.readOnly).map((tool) => tool.name),
);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function busyNow(sources: readonly BusySource[]): string | null {
  for (const source of sources) {
    const busy = source();
    if (busy !== null) return busy;
  }
  return null;
}

/** The hosts of one page: one agent session while the page lasts, so the call after another map opened
 *  says the map changed, and one call at a time over every map. */
export function createEditorAgentHosts(): { open(source: EditorAgentSource): OpenEditorAgentHost } {
  const session = createAgentSession();
  let queue: Promise<unknown> = Promise.resolve();
  return {
    open(source) {
      let open = true;
      const map = agentMapPort(source.model, source.history, source.problems);
      const busy = () => busyNow(source.busy);
      let ports: Promise<AgentPorts> | null = null;
      const portsNow = (): Promise<AgentPorts> => {
        if (ports !== null) return ports;
        const loading = source.load().then(({ english, content }) =>
          agentPortsOf({
            english,
            content,
            map: () => (open ? map : null),
            host: { busy, view: () => null },
          }),
        );
        // A load that failed is tried again by the next call.
        loading.catch(() => {
          if (ports === loading) ports = null;
        });
        ports = loading;
        return loading;
      };
      const answer = async (name: string, args: unknown): Promise<EditorAgentReply> => {
        const agentPorts = await portsNow();
        if (WRITE_TOOLS.has(name))
          for (let waited = 0; busy() !== null && waited < BUSY_WAIT_MS; waited += BUSY_POLL_MS)
            await sleep(BUSY_POLL_MS);
        return callTool(agentPorts, session, name, args);
      };
      return {
        call(name, args) {
          const reply = queue.then(() => answer(name, args));
          queue = reply.catch(() => undefined);
          return reply;
        },
        close() {
          open = false;
        },
      };
    },
  };
}

const pageHosts = createEditorAgentHosts();

/** The host of one open map, among the page's hosts. */
export const openEditorAgentHost = (source: EditorAgentSource): OpenEditorAgentHost => pageHosts.open(source);

/** The game's string tables in English, which name the content whatever language the player reads. */
const ENGLISH_STRINGS = 'eng';

/** What an editor session holds for its agent: its map, history and problems, and the content its first
 *  view loaded. */
export interface SessionAgentPieces {
  readonly model: MapModel;
  readonly history: History;
  readonly problems: MapProblems;
  readonly names: MapContentNames;
  readonly ground: Parameters<typeof groundTable>[0];
  readonly content: ContentSet;
  readonly choices: PlayerChoices;
  readonly busy: readonly BusySource[];
}

/** The agent's source over an editor session, its English words loaded at the first call. */
export function sessionAgentSource(pieces: SessionAgentPieces): EditorAgentSource {
  const { names, ground, content, choices } = pieces;
  return {
    model: pieces.model,
    history: pieces.history,
    problems: pieces.problems,
    busy: pieces.busy,
    load: async () => {
      const [english, strings] = await Promise.all([
        loadEditorMessages('eng'),
        loadGuiStrings(ENGLISH_STRINGS),
      ]);
      return {
        english,
        content: {
          names,
          checks: {
            isHeadquarters: choices.isHeadquarters,
            links: choices.linkRules,
            houseTribe: choices.houseTribe,
            isMonster: choices.isMonster,
          },
          ground: groundTable(ground),
          trade: { holds: choices.equipment.holds, takesBody: choices.body.takes },
          ...(strings === null ? {} : { displayName: englishNames(content, strings) }),
          production: buildingProduction(content),
        },
      };
    },
  };
}
