/** IPC channels for atomic installed-map snapshots and pack replacement. */
export const LIST_MAPS_CHANNEL = 'maps:list';
export const READ_MAP_CHANNEL = 'maps:read';
export const COMMIT_MAPS_CHANNEL = 'maps:commit';
export const READ_MAP_FILE_CHANNEL = 'maps:read-file';
/** The versions of the author's maps, by map id and a name the shell gave. */
export const LIST_MAP_VERSIONS_CHANNEL = 'maps:list-versions';
export const PUT_MAP_VERSION_CHANNEL = 'maps:put-version';
export const READ_MAP_VERSION_CHANNEL = 'maps:read-version';
export const REMOVE_MAP_VERSION_CHANNEL = 'maps:remove-version';

export const PICK_LOCAL_MAP_CHANNEL = 'maps:pick';
export const CANCEL_LOCAL_MAP_PICK_CHANNEL = 'maps:cancel-pick';
export const READ_MAP_SOURCE_CHANNEL = 'maps:read-source';
export const DROP_LOCAL_MAP_CHANNEL = 'maps:drop';
/** How many folders of the player's files the store keeps unread, and the request to show them in
 *  the system's file manager; the page names no path. */
export const UNREADABLE_MAPS_CHANNEL = 'maps:unreadable';
export const SHOW_UNREADABLE_MAPS_CHANNEL = 'maps:show-unreadable';
/** Shows the author's maps folder in the system's file manager; the page names no path. */
export const SHOW_MAPS_FOLDER_CHANNEL = 'maps:show-folder';
/** Reads the maps folder again and answers the maps served from a zip and the entries it cannot use. */
export const SCAN_MAPS_FOLDER_CHANNEL = 'maps:scan';
/** Unpacks an author's map served from a zip into a folder of its own, keeping the zip as a version. */
export const UNPACK_MAP_CHANNEL = 'maps:unpack';
/** Tells the shell the editor closed an author's map, whose folder may then take the map's title. */
export const MAP_CLOSED_CHANNEL = 'maps:closed';
/** Asks where to save a map's file and writes it there. */
export const SAVE_MAP_FILE_CHANNEL = 'maps:save-file';

/** Carries a `MessagePort` of the page to the shell, which serves the map store on it. */
export const MAPS_PORT_CHANNEL = 'maps:port';
/** What the page posts to its own window with that port; the app's `desktop-bridge.ts` spells it too. */
export const MAPS_PORT_MESSAGE = 'open-northland:maps-port';
