import type { DesktopServerReply } from '@open-northland/platform/desktop-account';
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import {
  ACCOUNT_REQUEST_CHANNEL,
  CANCEL_OUTSIDE_CHANNEL,
  COMPLETE_OUTSIDE_CHANNEL,
  SIGN_IN_OUTSIDE_CHANNEL,
} from './account/channels.js';
import { CURSOR_CONFINE_AVAILABLE_CHANNEL, SET_CURSOR_CONFINE_CHANNEL } from './cursor/channels.js';
import {
  EDITOR_AGENT_CALL_CHANNEL,
  EDITOR_AGENT_CHANGED_CHANNEL,
  EDITOR_AGENT_EDITOR_OPEN_CHANNEL,
  EDITOR_AGENT_REPLY_CHANNEL,
  EDITOR_AGENT_REVEAL_BUNDLE_CHANNEL,
  EDITOR_AGENT_SAVE_BUNDLE_CHANNEL,
  EDITOR_AGENT_SERVE_CHANNEL,
  EDITOR_AGENT_SET_ENABLED_CHANNEL,
  EDITOR_AGENT_STATUS_CHANNEL,
} from './editor-agent/channels.js';
import type { ClaudeBundleSave } from './editor-agent/claude-desktop/bundle.js';
import type { EditorAgentStatus } from './editor-agent/switch.js';
import { CLEAR_FAULTS_CHANNEL, FAULT_VERSIONS_CHANNEL, PENDING_FAULTS_CHANNEL } from './faults/channels.js';
import type { ShellFault } from './faults/store.js';
import {
  CANCEL_LOCAL_MAP_PICK_CHANNEL,
  COMMIT_MAPS_CHANNEL,
  DROP_LOCAL_MAP_CHANNEL,
  LIST_MAP_VERSIONS_CHANNEL,
  LIST_MAPS_CHANNEL,
  MAP_CLOSED_CHANNEL,
  MAPS_PORT_CHANNEL,
  MAPS_PORT_MESSAGE,
  PICK_LOCAL_MAP_CHANNEL,
  PUT_MAP_VERSION_CHANNEL,
  READ_MAP_CHANNEL,
  READ_MAP_FILE_CHANNEL,
  READ_MAP_SOURCE_CHANNEL,
  READ_MAP_VERSION_CHANNEL,
  REMOVE_MAP_VERSION_CHANNEL,
  SAVE_MAP_FILE_CHANNEL,
  SCAN_MAPS_FOLDER_CHANNEL,
  SHOW_MAPS_FOLDER_CHANNEL,
  SHOW_UNREADABLE_MAPS_CHANNEL,
  UNPACK_MAP_CHANNEL,
  UNREADABLE_MAPS_CHANNEL,
} from './maps/channels.js';
import { ORIGINAL_GAME_STATUS_CHANNEL, PICK_ORIGINAL_GAME_CHANNEL } from './original-game/channels.js';
import type { OriginalGamePick, OriginalGameStatus } from './original-game/gate.js';
import {
  FULLSCREEN_CHANGED_CHANNEL,
  IS_FULLSCREEN_CHANNEL,
  SET_FULLSCREEN_CHANNEL,
} from './window/fullscreen-channels.js';

// The app reads the mode synchronously, so the preload mirrors it: asked once, then kept by the events.
let active = ipcRenderer.sendSync(IS_FULLSCREEN_CHANNEL) === true;
const listeners = new Set<() => void>();
ipcRenderer.on(FULLSCREEN_CHANGED_CHANNEL, (_event, next: unknown) => {
  active = next === true;
  for (const listener of listeners) listener();
});

const cursorConfine =
  ipcRenderer.sendSync(CURSOR_CONFINE_AVAILABLE_CHANNEL) === true
    ? {
        set: async (mode: unknown): Promise<void> => {
          await ipcRenderer.invoke(SET_CURSOR_CONFINE_CHANNEL, mode);
        },
      }
    : undefined;

// A worker of the page reaches the map store over a port: the page posts one end to its own window,
// since a port does not cross the bridge below, and the shell serves the store on it.
window.addEventListener('message', (event) => {
  if (event.source !== window || event.data !== MAPS_PORT_MESSAGE) return;
  const [port] = event.ports;
  if (port !== undefined) ipcRenderer.postMessage(MAPS_PORT_CHANNEL, null, [port]);
});

// The page answers the editor agent's calls through the handler it serves them with; a handler that
// fails answers nothing whole, which the shell tells the agent.
type AgentHandler = (name: string, args: unknown) => Promise<unknown>;
let agentHandler: AgentHandler | null = null;
ipcRenderer.on(EDITOR_AGENT_CALL_CHANNEL, (_event, call: { id: number; name: string; args: unknown }) => {
  const handler = agentHandler;
  if (handler === null) return;
  void Promise.resolve(call)
    .then(({ name, args }) => handler(name, args))
    .then(
      (reply) => ipcRenderer.send(EDITOR_AGENT_REPLY_CHANNEL, { id: call.id, reply }),
      () => ipcRenderer.send(EDITOR_AGENT_REPLY_CHANNEL, { id: call.id, reply: null }),
    );
});

const agentListeners = new Set<(status: EditorAgentStatus) => void>();
ipcRenderer.on(EDITOR_AGENT_CHANGED_CHANNEL, (_event, status: EditorAgentStatus) => {
  for (const listener of agentListeners) listener(status);
});

// The shape `packages/platform/src/desktop-bridge.ts` declares as `window.desktop`.
contextBridge.exposeInMainWorld('desktop', {
  fullscreen: {
    isActive: (): boolean => active,
    set: async (next: unknown): Promise<void> => {
      await ipcRenderer.invoke(SET_FULLSCREEN_CHANNEL, next === true);
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  },
  ...(cursorConfine === undefined ? {} : { cursorConfine }),
  editorAgent: {
    serve: (handler: AgentHandler): void => {
      agentHandler = handler;
      ipcRenderer.send(EDITOR_AGENT_SERVE_CHANNEL);
    },
    editorOpen: (open: unknown): void => {
      ipcRenderer.send(EDITOR_AGENT_EDITOR_OPEN_CHANNEL, open === true);
    },
    status: (): Promise<EditorAgentStatus> => ipcRenderer.invoke(EDITOR_AGENT_STATUS_CHANNEL),
    setEnabled: (on: unknown): Promise<EditorAgentStatus> =>
      ipcRenderer.invoke(EDITOR_AGENT_SET_ENABLED_CHANNEL, on === true),
    saveClaudeExtension: (): Promise<ClaudeBundleSave> =>
      ipcRenderer.invoke(EDITOR_AGENT_SAVE_BUNDLE_CHANNEL),
    revealClaudeExtension: (): Promise<boolean> => ipcRenderer.invoke(EDITOR_AGENT_REVEAL_BUNDLE_CHANNEL),
    subscribe: (listener: (status: EditorAgentStatus) => void): (() => void) => {
      agentListeners.add(listener);
      return () => {
        agentListeners.delete(listener);
      };
    },
  },
  originalGame: {
    status: (): Promise<OriginalGameStatus> => ipcRenderer.invoke(ORIGINAL_GAME_STATUS_CHANNEL),
    pickFolder: (): Promise<OriginalGamePick> => ipcRenderer.invoke(PICK_ORIGINAL_GAME_CHANNEL),
  },
  maps: {
    drop: (file: File) => ipcRenderer.invoke(DROP_LOCAL_MAP_CHANNEL, webUtils.getPathForFile(file)),
    pick: (kind: unknown) => ipcRenderer.invoke(PICK_LOCAL_MAP_CHANNEL, kind),
    cancelPick: () => ipcRenderer.invoke(CANCEL_LOCAL_MAP_PICK_CHANNEL),
    saveFile: (name: unknown, bytes: unknown) => ipcRenderer.invoke(SAVE_MAP_FILE_CHANNEL, name, bytes),
    readSource: (entryId: unknown) => ipcRenderer.invoke(READ_MAP_SOURCE_CHANNEL, entryId),
    list: () => ipcRenderer.invoke(LIST_MAPS_CHANNEL),
    readFile: (mapId: unknown, suffix: unknown) => ipcRenderer.invoke(READ_MAP_FILE_CHANNEL, mapId, suffix),
    readMap: (mapId: unknown, part?: unknown) => ipcRenderer.invoke(READ_MAP_CHANNEL, mapId, part),
    commit: (drop: unknown, put: unknown, sources: unknown) =>
      ipcRenderer.invoke(COMMIT_MAPS_CHANNEL, drop, put, sources),
    listVersions: (mapId: unknown) => ipcRenderer.invoke(LIST_MAP_VERSIONS_CHANNEL, mapId),
    putVersion: (mapId: unknown, kind: unknown, zip: unknown, madeAt: unknown) =>
      ipcRenderer.invoke(PUT_MAP_VERSION_CHANNEL, mapId, kind, zip, madeAt),
    readVersion: (mapId: unknown, name: unknown) => ipcRenderer.invoke(READ_MAP_VERSION_CHANNEL, mapId, name),
    removeVersion: (mapId: unknown, name: unknown) =>
      ipcRenderer.invoke(REMOVE_MAP_VERSION_CHANNEL, mapId, name),
    unreadableCopies: (): Promise<number> => ipcRenderer.invoke(UNREADABLE_MAPS_CHANNEL),
    showUnreadableCopies: async (): Promise<void> => {
      await ipcRenderer.invoke(SHOW_UNREADABLE_MAPS_CHANNEL);
    },
    showFolder: async (): Promise<void> => {
      await ipcRenderer.invoke(SHOW_MAPS_FOLDER_CHANNEL);
    },
    scanFolder: (): Promise<unknown> => ipcRenderer.invoke(SCAN_MAPS_FOLDER_CHANNEL),
    unpack: (mapId: unknown): Promise<unknown> => ipcRenderer.invoke(UNPACK_MAP_CHANNEL, mapId),
    closed: async (mapId: unknown): Promise<void> => {
      await ipcRenderer.invoke(MAP_CLOSED_CHANNEL, mapId);
    },
  },
  account: {
    request: (server: unknown, request: unknown): Promise<DesktopServerReply | null> =>
      ipcRenderer.invoke(ACCOUNT_REQUEST_CHANNEL, server, request),
    signInOutside: (
      server: unknown,
      provider: unknown,
      linking: unknown,
    ): Promise<DesktopServerReply | null> =>
      ipcRenderer.invoke(SIGN_IN_OUTSIDE_CHANNEL, server, provider, linking),
    completeOutside: (name: unknown, terms: unknown): Promise<DesktopServerReply | null> =>
      ipcRenderer.invoke(COMPLETE_OUTSIDE_CHANNEL, name, terms),
    cancelOutside: async (): Promise<void> => {
      await ipcRenderer.invoke(CANCEL_OUTSIDE_CHANNEL);
    },
  },
  faults: {
    pending: (): Promise<ShellFault[]> => ipcRenderer.invoke(PENDING_FAULTS_CHANNEL),
    clear: async (ids: unknown): Promise<void> => {
      await ipcRenderer.invoke(CLEAR_FAULTS_CHANNEL, ids);
    },
    versions: (): Promise<Record<string, string>> => ipcRenderer.invoke(FAULT_VERSIONS_CHANNEL),
  },
});
