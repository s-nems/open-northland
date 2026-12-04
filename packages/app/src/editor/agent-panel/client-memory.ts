import { type AgentClient, DEFAULT_AGENT_CLIENT, isAgentClient } from './clients.js';

/** The client the player last picked in the AI popover; kept in this browser only. */
const STORAGE_KEY = 'open-northland.editor.agentClient';

export function readAgentClient(): AgentClient {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isAgentClient(stored) ? stored : DEFAULT_AGENT_CLIENT;
  } catch {
    // Storage denied (private mode): every popover opens on the default client.
    return DEFAULT_AGENT_CLIENT;
  }
}

export function storeAgentClient(client: AgentClient): void {
  try {
    if (client === DEFAULT_AGENT_CLIENT) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, client);
  } catch {
    // Storage denied: the pick lasts as long as the editor stays open.
  }
}
