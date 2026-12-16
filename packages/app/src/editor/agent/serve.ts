import type { SubMapId } from '@open-northland/data';
import type { MapModel } from '@open-northland/editor/model';
import { diag } from '@open-northland/platform/log';
import { attachEditorAgentHost } from '@open-northland/world-view/platform/editor-agent';
import type { MapProblems } from '../check/problems.js';
import type { SettlingHistory } from '../view/bridge.js';
import type { BusySource } from './busy.js';
import type { OpenEditorAgentHost, SessionAgentPieces } from './host.js';
import type { ScopeWorlds } from './scope-worlds.js';

/** What an editor session gives its agent beside the modules: the map, its history, what the player
 *  types, the content's names and ground, and its views. */
export interface SessionAgentDeps
  extends Omit<SessionAgentPieces, 'problems' | 'busy' | 'scopes' | 'history'> {
  readonly history: SettlingHistory;
  readonly saver: { readonly typing: boolean };
}

/** The agent's modules, which only a session in a desktop shell loads. */
export interface AgentModules {
  open(pieces: SessionAgentPieces): OpenEditorAgentHost;
  busy(history: SettlingHistory, saver: SessionAgentDeps['saver']): readonly BusySource[];
  scopes(model: MapModel): ScopeWorlds;
}

async function agentModules(): Promise<AgentModules> {
  const [host, busy, scopes] = await Promise.all([
    import('./host.js'),
    import('./busy.js'),
    import('./scope-worlds.js'),
  ]);
  return {
    open: (pieces) => host.openEditorAgentHost(host.sessionAgentSource(pieces)),
    busy: busy.editorBusy,
    scopes: (model) => scopes.workerScopeWorlds(model),
  };
}

/** The agent's host of one editor session, from the session's start until it ends. */
export interface ServedAgent {
  /** A view shows `scope`, the map's problems checked by then: the first view opens the host, and
   *  every view lets go the world built off the view for the scope it shows. */
  shown(scope: SubMapId | null, problems: MapProblems): void;
  /** Ends the host and the worlds it built. */
  stop(): void;
}

/**
 * Attaches the agent's host of an editor session at once: a call while the map opens waits for the
 * first view to show it, and the host opens once `load` brought the agent's modules.
 */
export function serveSessionAgent(
  deps: SessionAgentDeps,
  load: () => Promise<AgentModules> = agentModules,
): ServedAgent {
  let stopped = false;
  let host: OpenEditorAgentHost | null = null;
  let scopes: ScopeWorlds | null = null;
  /** Gives the host the problems once a view shows the map, or null once the session ends first. */
  let shownFirst: (problems: MapProblems | null) => void = () => undefined;
  const firstShown = new Promise<MapProblems | null>((resolve) => {
    shownFirst = resolve;
  });
  const { saver, ...pieces } = deps;
  const pending = Promise.all([load(), firstShown]).then(([modules, problems]) => {
    if (stopped || problems === null) return null;
    const worlds = modules.scopes(deps.model);
    scopes = worlds;
    host = modules.open({ ...pieces, problems, busy: modules.busy(deps.history, saver), scopes: worlds });
    return host;
  });
  pending.catch((error: unknown) =>
    diag.warn('content', `the editor agent is unavailable: ${String(error)}`),
  );
  const release = attachEditorAgentHost(pending);
  return {
    shown(scope, problems) {
      shownFirst(problems);
      scopes?.release(scope);
    },
    stop() {
      stopped = true;
      shownFirst(null);
      release();
      host?.close();
    },
  };
}
