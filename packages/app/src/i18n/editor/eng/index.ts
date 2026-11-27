import { check } from './check.js';
import { library } from './library.js';
import { mapFile } from './map-file.js';
import { objects } from './objects.js';
import { players } from './players.js';
import { rules } from './rules.js';
import { shell } from './shell.js';
import { terrain } from './terrain.js';
import { texts } from './texts.js';

export const editorMessages = {
  shell,
  library,
  mapFile,
  terrain,
  objects,
  players,
  rules,
  texts,
  check,
} as const;

type Strings<T> = { readonly [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };

/** The editor's words: `shell` for the frame, `library` for „Moje mapy”, `mapFile` for a map saved to
 *  a file and read from one, then one entry per stage, which opens with the stage's tab label `name`.
 *  Every other language `satisfies` it, so a missing key is a compile error. */
export type EditorMessages = Strings<typeof editorMessages>;
