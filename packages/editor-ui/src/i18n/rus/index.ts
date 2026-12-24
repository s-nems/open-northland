import type { EditorMessages } from '../eng/index.js';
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
} as const satisfies EditorMessages;
