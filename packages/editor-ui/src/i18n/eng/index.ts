import { agent } from './agent.js';
import { balance } from './balance.js';
import { check } from './check.js';
import { converter } from './converter.js';
import { first } from './first.js';
import { help } from './help.js';
import { items } from './items.js';
import { library } from './library.js';
import { mapFile } from './map-file.js';
import { objects } from './objects.js';
import { peoples } from './peoples.js';
import { players } from './players.js';
import { rules } from './rules.js';
import { shell } from './shell.js';
import { subMaps } from './sub-maps.js';
import { terrain } from './terrain.js';
import { texts } from './texts.js';
import { versions } from './versions.js';

export const editorMessages = {
  shell,
  library,
  versions,
  mapFile,
  first,
  help,
  terrain,
  objects,
  players,
  peoples,
  items,
  rules,
  texts,
  balance,
  check,
  converter,
  subMaps,
  agent,
} as const;

type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };

/** The editor's words: `shell` for the frame, `library` for "My maps", `versions` for the versions
 *  panel, `mapFile` for a map saved to a file and read from one, `first` for the first screen and
 *  "New map", `help` for the help's pages,
 *  then one entry per stage, which opens with the stage's tab label `name`,
 *  `subMaps` for the sub-maps every stage meets, and `agent` for the top bar's AI agent connection.
 *  Every other language `satisfies` it, so a missing key is a compile error. */
export type EditorMessages = Strings<typeof editorMessages>;
