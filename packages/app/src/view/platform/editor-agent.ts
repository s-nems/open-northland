/** What a tool call answers an AI agent: its text and whether it is a refusal. */
export interface EditorAgentReply {
  readonly text: string;
  readonly isError: boolean;
}

/** Whether the shell's server for an agent runs, and its port; null while it holds none. */
export interface EditorAgentStatus {
  readonly enabled: boolean;
  readonly port: number | null;
}

/** `window.desktop.editorAgent`: the shell's local server an AI agent calls the editor's tools through.
 *  The page serves every call; the shell sends one at a time. */
export interface DesktopEditorAgent {
  serve(handler: (name: string, args: unknown) => Promise<EditorAgentReply>): void;
  status(): Promise<EditorAgentStatus>;
}

/** What answers the agent's calls while a map is open in the editor. */
export interface EditorAgentHost {
  call(name: string, args: unknown): Promise<EditorAgentReply>;
}

const NO_MAP: EditorAgentReply = {
  text: 'noMap  No map is open in the editor. Ask the player to open a map in the map editor, then call again.',
  isError: true,
};
const FAILED: EditorAgentReply = {
  text: 'internal  The editor failed while answering. Ask the player to open the map again, then call again.',
  isError: true,
};

let host: EditorAgentHost | null = null;
let served = false;

export function desktopEditorAgent(): DesktopEditorAgent | null {
  return typeof window === 'undefined' ? null : (window.desktop?.editorAgent ?? null);
}

/** The answer to an agent's call: the attached host's, or that no map is open. */
export function answerEditorAgent(name: string, args: unknown): Promise<EditorAgentReply> {
  return host === null ? Promise.resolve(NO_MAP) : host.call(name, args).catch(() => FAILED);
}

/** Serves the agent's calls from this page, once; a browser has no shell to serve. */
export function serveEditorAgent(): void {
  const agent = desktopEditorAgent();
  if (agent === null || served) return;
  served = true;
  agent.serve(answerEditorAgent);
}

/** `next` answers the agent's calls until the returned function detaches it. */
export function attachEditorAgentHost(next: EditorAgentHost): () => void {
  host = next;
  return () => {
    if (host === next) host = null;
  };
}
