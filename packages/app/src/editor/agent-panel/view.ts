import { formatMessage } from '@open-northland/i18n';
import type { EditorAgentStatus } from '@open-northland/platform/desktop-bridge';
import type { EditorMessages } from '../../i18n/editor/index.js';
import { agentAddress } from './clients.js';

/** A browser without the shell, the switch off, on with the server not started yet, on at the address
 *  clients know, on at another port, or switched on with a server that failed to start. */
export type AgentPanelState = 'web' | 'off' | 'starting' | 'on' | 'moved' | 'failed';

export interface AgentPanelView {
  readonly state: AgentPanelState;
  /** Whether the switch shows on; null where there is no switch. */
  readonly switchedOn: boolean | null;
  /** The top bar button's accessible name and tip, which says the state. */
  readonly name: string;
  /** The header's line under the title: what the state allows, why it did not start, or the
   *  browser's notice. */
  readonly summary: string;
  /** A changed address, said beside an otherwise running connection; null otherwise. */
  readonly warning: string | null;
  readonly address: string | null;
}

/** What the panel and its button show for the shell's `status`, null in a browser. */
export function agentPanelView(
  status: EditorAgentStatus | null,
  words: EditorMessages['agent'],
): AgentPanelView {
  if (status === null)
    return {
      state: 'web',
      switchedOn: null,
      name: words.title,
      summary: words.web,
      warning: null,
      address: null,
    };
  if (!status.enabled)
    return {
      state: 'off',
      switchedOn: false,
      name: words.off,
      summary: words.offSummary,
      warning: null,
      address: null,
    };
  if (status.port === null && status.failed === undefined)
    return {
      state: 'starting',
      switchedOn: true,
      name: words.starting,
      summary: words.startingSummary,
      warning: null,
      address: null,
    };
  if (status.port === null) {
    const summary =
      status.failed === 'portsTaken'
        ? formatMessage(words.portsTaken, { port: status.defaultPort })
        : words.notStarted;
    return { state: 'failed', switchedOn: true, name: words.failed, summary, warning: null, address: null };
  }
  const moved = status.port !== status.defaultPort;
  return {
    state: moved ? 'moved' : 'on',
    switchedOn: true,
    name: words.on,
    summary: words.onSummary,
    warning: moved ? formatMessage(words.moved, { port: status.defaultPort }) : null,
    address: agentAddress(status.port),
  };
}

/** The popover's two pages while the connection runs: how to connect a client, and what the agent did. */
export type AgentPanelPage = 'connect' | 'activity';
export const AGENT_PANEL_PAGES: readonly AgentPanelPage[] = ['connect', 'activity'];

/** The page the popover opens on: what the agent did once it called, else how to connect one. */
export const openingPage = (loggedCalls: number): AgentPanelPage =>
  loggedCalls > 0 ? 'activity' : 'connect';
