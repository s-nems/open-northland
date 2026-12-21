import { join, posix, resolve, win32 } from 'node:path';

/** The `to:` names of the two `extraResources` entries in `electron-builder.yml`. */
const APP_RESOURCE_DIR = 'app';
const CONTENT_RESOURCE_DIR = 'content';

/** The folder under Electron's `userData` that holds downloaded and converted maps. Not `maps`: Windows
 *  and macOS take that for the `Maps` folder of the author's maps. */
const INSTALLED_MAPS_DIR = 'installed-maps';
/** Where an older build kept the installed store, moved to `INSTALLED_MAPS_DIR` at start. */
const OLDER_INSTALLED_MAPS_DIR = 'maps';
/** The folder under Electron's `userData` that holds the author's maps, one folder per map; and the
 *  cache of what the shell read there, which it may lose. */
const AUTHOR_MAPS_DIR = 'Maps';
const AUTHOR_MAPS_CACHE = 'maps-folder.json';
/** The folder under Electron's `userData` that holds the faults the shell recorded for the page. */
const FAULTS_DIR = 'faults';
/** The folder under Electron's `userData` that keeps what the system's trash refused or the app runs
 *  in a Flatpak without: removed maps, versions and map files, for the user to take back. */
const TRASH_DIR = 'trash';

/** The env override Vite honours too: an absolute path or one relative to the repo root. */
export const CONTENT_DIR_ENV = 'ON_CONTENT_DIR';

export interface ShellRootInputs {
  readonly packaged: boolean;
  /** Electron's `process.resourcesPath`. */
  readonly resourcesPath: string;
  readonly repoRoot: string;
  readonly contentDirOverride: string | undefined;
}

export interface ShellRoots {
  /** The built web app (`packages/app/dist`). */
  readonly appRoot: string;
  /** The converted content tree, served as static files beside the app. */
  readonly contentRoot: string;
}

/** A packaged app carries both trees as resources; a dev run serves the checkout's own builds. */
export function resolveShellRoots(inputs: ShellRootInputs): ShellRoots {
  if (inputs.packaged) {
    return {
      appRoot: join(inputs.resourcesPath, APP_RESOURCE_DIR),
      contentRoot: join(inputs.resourcesPath, CONTENT_RESOURCE_DIR),
    };
  }
  return {
    appRoot: resolve(inputs.repoRoot, 'packages/app/dist'),
    contentRoot: resolve(inputs.repoRoot, inputs.contentDirOverride ?? 'content'),
  };
}

/** Where downloaded and converted maps live: the manifest `installed.json` and one immutable folder of
 *  files per write, `files/<uuid>/<mapId><suffix>`, which the page serves under `/maps/`. */
export function installedMapsRoot(userDataPath: string): string {
  return join(userDataPath, INSTALLED_MAPS_DIR);
}

/** Where an older build kept the installed store, which may be the author's `Maps/` folder too. */
export function olderInstalledMapsRoot(userDataPath: string): string {
  return join(userDataPath, OLDER_INSTALLED_MAPS_DIR);
}

/** Where the author's maps lie as loose files, a folder per map named after its title:
 *  `Maps/<title>/<mapId><suffix>`, its versions in `Maps/<title>/Versions/` and `.../Versions/Auto/`. */
export function authorMapsRoot(userDataPath: string): string {
  return join(userDataPath, AUTHOR_MAPS_DIR);
}

/** Where the shell caches what it read of the author's maps folder: records, sizes, times, digests. */
export function authorMapsCache(userDataPath: string): string {
  return join(userDataPath, AUTHOR_MAPS_CACHE);
}

/** Where removed maps and versions go when the system's trash refuses them or the app runs in a
 *  Flatpak. */
export function ownTrashRoot(userDataPath: string): string {
  return join(userDataPath, TRASH_DIR);
}

/** Where recorded shell faults wait for the page: `<userData>/faults/<id>.json`. */
export function faultsRoot(userDataPath: string): string {
  return join(userDataPath, FAULTS_DIR);
}

/** The folder Electron names the profile after: `package.json`'s `productName`, else its `name`, in
 *  packaged and development runs alike, since electron-builder adds no `productName` to it. */
export const PROFILE_NAME = '@open-northland/desktop';

/** The shell's profile (Electron's `userData`) as a process outside the shell finds it: Electron's
 *  `appData` for the platform plus {@link PROFILE_NAME}. A `--user-data-dir` run is not found. */
export function shellProfileRoot(
  platform: NodeJS.Platform,
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  if (platform === 'win32')
    return win32.join(env.APPDATA ?? win32.join(home, 'AppData', 'Roaming'), PROFILE_NAME);
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', PROFILE_NAME);
  const config = env.XDG_CONFIG_HOME;
  return posix.join(
    config === undefined || config === '' ? posix.join(home, '.config') : config,
    PROFILE_NAME,
  );
}
