/** IPC channels for atomic installed-map snapshots and pack replacement. */
export const LIST_MAPS_CHANNEL = 'maps:list';
export const READ_MAP_CHANNEL = 'maps:read';
export const COMMIT_MAPS_CHANNEL = 'maps:commit';
export const READ_MAP_FILE_CHANNEL = 'maps:read-file';

export const PICK_LOCAL_MAP_CHANNEL = 'maps:pick';
export const CANCEL_LOCAL_MAP_PICK_CHANNEL = 'maps:cancel-pick';
export const READ_MAP_SOURCE_CHANNEL = 'maps:read-source';
export const DROP_LOCAL_MAP_CHANNEL = 'maps:drop';
/** Asks where to save a map's file and writes it there. */
export const SAVE_MAP_FILE_CHANNEL = 'maps:save-file';

/** Carries a `MessagePort` of the page to the shell, which serves the map store on it. */
export const MAPS_PORT_CHANNEL = 'maps:port';
/** What the page posts to its own window with that port; the app's `desktop-bridge.ts` spells it too. */
export const MAPS_PORT_MESSAGE = 'open-northland:maps-port';
