import type { EditorMessages } from '../eng/index.js';
import { agent } from './agent.js';
import { campaigns } from './campaigns.js';
import { check } from './check.js';
import { first } from './first.js';
import { help } from './help.js';
import { library } from './library.js';
import { mapFile } from './map-file.js';
import { objects } from './objects.js';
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
  campaigns,
  first,
  help,
  terrain,
  objects,
  players,
  rules,
  texts,
  check,
  subMaps,
  agent,
} as const satisfies EditorMessages;
