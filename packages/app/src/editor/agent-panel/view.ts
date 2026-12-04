import type { EditorMessages } from '../../i18n/editor/index.js';
import { formatMessage } from '../../i18n/index.js';
import type { EditorAgentStatus } from '../../view/platform/editor-agent.js';
import { agentAddress, type ConnectionSnippet, connectionSnippets } from './snippets.js';

/** A browser without the shell, the switch off, on at the address clients know, on at another port,
 *  or switched on without a server. */
export type AgentPanelState = 'web' | 'off' | 'on' | 'moved' | 'failed';

export interface AgentPanelView {
  readonly state: AgentPanelState;
  /** Whether the switch shows on; null where there is no switch. */
  readonly switchedOn: boolean | null;
  /** The top bar button's accessible name and tip, which says the state. */
  readonly name: string;
  /** The line under the switch: how to begin, a changed address, a failure or the browser's notice. */
  readonly notice: string | null;
  readonly address: string | null;
  readonly snippets: readonly ConnectionSnippet[];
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
      notice: words.web,
      address: null,
      snippets: [],
    };
  const quiet = { address: null, snippets: [] };
  if (!status.enabled)
    return { state: 'off', switchedOn: false, name: words.off, notice: words.offHint, ...quiet };
  if (status.port === null) {
    const notice =
      status.failed === 'portsTaken'
        ? formatMessage(words.portsTaken, { port: status.defaultPort })
        : words.notStarted;
    return { state: 'failed', switchedOn: true, name: words.failed, notice, ...quiet };
  }
  const address = agentAddress(status.port);
  const moved = status.port !== status.defaultPort;
  return {
    state: moved ? 'moved' : 'on',
    switchedOn: true,
    name: words.on,
    notice: moved ? formatMessage(words.moved, { port: status.defaultPort }) : null,
    address,
    snippets: connectionSnippets(address),
  };
}
